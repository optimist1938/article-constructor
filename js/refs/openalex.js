// OpenAlex (https://openalex.org), the free scholarly index used for paper details and suggestions.
// Called straight from the browser (OpenAlex allows cross-site requests).
//
// Politeness and cost (OpenAlex docs, help.openalex.org, Nov 2026):
//  - Without a key each visitor (IP address) gets $0.10 of use a day and 10 requests a second.
//    Looking up one work and autocomplete are free; a `search` costs $0.001, so about 100 a day.
//  - Requests go out one at a time, at most about 6 a second.
//  - Results are cached in this browser for two weeks, so a paper is looked up once.
//  - Searches are the last resort: autocomplete (free) is tried first.
//  - Nothing personal is sent: no email, no `mailto=`. A visitor may add their own free OpenAlex key in Settings;
//    it is stored only in their browser and sent only with their own requests (`api_key=`).

import { getPref, storePrefix } from "../storage/local.js";
import { AX_NEW, normTitle, paperRef } from "./parse.js";

const BASE = "https://api.openalex.org";
const GAP_MS = 170, TTL_MS = 14 * 864e5, CACHE_MAX = 500;
const CACHE_KEY = storePrefix + "oa-cache";

// What the page knows about reaching OpenAlex.
export const net = {
  offlineUntil: 0,   // a network failure pauses requests for a minute
  budgetUntil: 0,    // the free daily allowance for searches is used up until this time (ms)
};
export const searchesBlocked = () => Date.now() < net.budgetUntil;

// ---------- cache ----------
let cache = null;
function loadCache() {
  if (cache) return cache;
  try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"); } catch (e) { cache = {}; }
  return cache;
}
function cacheGet(k) { const e = loadCache()[k]; return e && Date.now() - e.t < TTL_MS ? e.v : undefined; }
function cachePut(k, v) {
  const c = loadCache(); c[k] = { t: Date.now(), v };
  const keys = Object.keys(c);
  if (keys.length > CACHE_MAX) keys.sort((a, b) => c[a].t - c[b].t).slice(0, keys.length - CACHE_MAX).forEach(x => delete c[x]);
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch (e) {}
}
async function cached(key, fetcher) {
  const hit = cacheGet(key); if (hit !== undefined) return hit;
  const v = await fetcher();
  cachePut(key, v);
  return v;
}

// ---------- requests: one at a time ----------
let chain = Promise.resolve(), lastAt = 0;
const wait = ms => new Promise(r => setTimeout(r, ms));
export class OAError extends Error { constructor(kind, msg) { super(msg); this.kind = kind; } }

function get(path, params) {
  const run = async () => {
    if (Date.now() < net.offlineUntil) throw new OAError("offline", "OpenAlex could not be reached");
    const gap = lastAt + GAP_MS - Date.now(); if (gap > 0) await wait(gap);
    lastAt = Date.now();
    const u = new URL(BASE + path);
    for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v);
    const key = getPref("openalexKey", ""); if (key) u.searchParams.set("api_key", key);
    for (let attempt = 0; ; attempt++) {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 9000);
      let r;
      try { r = await fetch(u, { signal: ctl.signal }); }
      catch (e) { if (e.name !== "AbortError") net.offlineUntil = Date.now() + 60e3; throw new OAError("offline", "OpenAlex could not be reached"); }
      finally { clearTimeout(tm); }
      if (r.status === 429) {
        const body = await r.json().catch(() => ({}));
        if (body.reason === "daily_budget") {
          net.budgetUntil = Date.now() + (+r.headers.get("X-RateLimit-Reset") || 3600) * 1000;
          throw new OAError("budget", "OpenAlex's free daily allowance is used up");
        }
        if (attempt < 2) { await wait(Math.min(5, +r.headers.get("Retry-After") || 1) * 1000); continue; }
      }
      if (r.status === 404) throw new OAError("notfound", "Not in OpenAlex");
      if (!r.ok) throw new OAError("http", "OpenAlex answered " + r.status);
      return r.json();
    }
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}

// ---------- records ----------
const WORK_FIELDS = "id,doi,display_name,publication_year,authorships,locations";
// An OpenAlex work -> the `meta` stored on an evidence item.
export function fromWork(w) {
  const pub = (w.locations || []).find(l => l.source && l.source.type && l.source.type !== "repository");
  return { title: (w.display_name || w.title || "").replace(/\s+/g, " ").trim(),
    authors: (w.authorships || []).map(a => a.author && a.author.display_name).filter(Boolean),
    year: String(w.publication_year || ""), venue: pub ? pub.source.display_name : "", url: pub && pub.landing_page_url || "" };
}
// An OpenAlex work -> its source id on the map (arXiv id first, then DOI, then OpenAlex id).
export function srcOfWork(w) {
  const doi = String(w.doi || w.external_id || "").replace(/^https?:\/\/doi\.org\//i, "");
  const ax = doi.match(new RegExp(`^10\\.48550/arxiv\\.(${AX_NEW})`, "i"));
  return ax ? "arXiv:" + ax[1] : doi ? "doi:" + doi : "openalex:" + String(w.id).split("/").pop();
}

// The full record of one work, by OpenAlex id ("W123…") or "doi:10.…" -> meta, or null if OpenAlex does not know it.
// Free (a single-work lookup) and cached. Venue and year come from the record's published location, if it has one.
export function workMeta(id) {
  return cached("m:" + id.toLowerCase(), async () => {
    try { const meta = fromWork(await get("/works/" + encodeURI(id), { select: WORK_FIELDS })); return meta.title ? meta : null; }
    catch (e) { if (e.kind === "notfound") return null; throw e; }
  });
}

// Full details for a paper reference (from parse.js paperRef) -> meta, or null if OpenAlex does not know it.
export function lookupMeta(p) {
  const id = p.kind === "oa" ? p.id : "doi:" + p.doi;
  return cached("w:" + id.toLowerCase(), async () => {
    const found = await workMeta(id);
    if (!found) return null;
    const meta = { ...found };
    // A preprint record may not know where the paper was published: look for a published record with the same title.
    if (!meta.venue && !searchesBlocked()) try {
      const q = await get("/works", { per_page: 8, select: WORK_FIELDS, filter: "title.search:" + meta.title.replace(/[,:|]/g, " ") });
      const hit = (q.results || []).map(fromWork).find(x => x.venue && normTitle(x.title) === normTitle(meta.title));
      if (hit) Object.assign(meta, { venue: hit.venue, year: hit.year || meta.year, url: hit.url });
    } catch (e) {}
    return meta;
  });
}

// Suggestions while typing (free). -> [{ src, oa, meta: { title, authors, year, venue } }]
// Autocomplete gives only a title, an author hint and ids, never the venue or year: `oa` (the OpenAlex id) lets the
// caller fetch the full record with workMeta().
export function autocomplete(q) {
  q = q.slice(0, 200);
  return cached("ac:" + normTitle(q), async () => {
    const j = await get("/autocomplete/works", { q });
    return (j.results || []).slice(0, 8).map(r => ({ src: srcOfWork(r), oa: String(r.id || "").split("/").pop(),
      meta: { title: String(r.display_name || "").replace(/\s+/g, " ").trim(), authors: String(r.hint || "").replace(/,?\s*et al\.?$/, "").split(/,\s*/).filter(Boolean), year: "", venue: "" } }));
  });
}

// A title, or a whole pasted reference -> { src, meta } when OpenAlex has a paper whose title clearly matches, else null.
export async function findByText(text) {
  if (normTitle(text).split(" ").length < 3) return null;
  // The whole text, then its longest sentence-like pieces (in a pasted reference the title is usually one of them).
  const parts = text.split(/\.\s+|\s+[—–]\s+|["“”]/).map(s => s.trim()).filter(s => normTitle(s).split(" ").length >= 3 && s !== text)
    .sort((a, b) => b.length - a.length).slice(0, 3);
  const pieces = [text, ...parts];
  // 1. Autocomplete (free).
  for (const piece of pieces) {
    const q = normTitle(piece);
    const hit = (await autocomplete(piece).catch(() => [])).find(o => titleMatches(o.meta.title, q));
    if (hit) { const meta = await lookupMeta(paperRef(hit.src)).catch(() => null); return { src: hit.src, meta: meta || hit.meta }; }
  }
  // 2. Search (costs part of the daily allowance).
  for (const piece of pieces) { if (searchesBlocked()) break; const f = await findByTitle(piece).catch(() => null); if (f) return f; }
  return null;
}
function titleMatches(t, q) {
  const tt = normTitle(t);
  return tt.length >= 12 && (tt === q || (q.includes(tt) && tt.length >= 20) || (tt.includes(q) && q.length >= 0.85 * tt.length));
}
async function findByTitle(text) {
  const q = normTitle(text);
  const res = await cached("s:" + q, () => get("/works", { per_page: 10, select: WORK_FIELDS, search: text.slice(0, 300) }).then(j => j.results || []));
  const hits = res.filter(w => titleMatches(w.display_name, q)); if (!hits.length) return null;
  const best = hits.sort((a, b) => normTitle(b.display_name).length - normTitle(a.display_name).length)[0], key = normTitle(best.display_name);
  const same = hits.filter(w => normTitle(w.display_name) === key);
  const axW = same.find(w => srcOfWork(w).startsWith("arXiv:"));
  const pubW = same.find(w => fromWork(w).venue), doiW = pubW && pubW.doi ? pubW : same.find(w => w.doi);
  const src = axW ? srcOfWork(axW) : doiW ? srcOfWork(doiW) : srcOfWork(best);
  const meta = fromWork(pubW || best); if (!meta.authors.length) meta.authors = fromWork(best).authors;
  return { src, meta };
}

// Why OpenAlex is not helping right now, in words, or "" when it is fine.
export function netMsg() {
  if (Date.now() < net.offlineUntil) return "OpenAlex cannot be reached right now. Links still work; details fill in later.";
  if (searchesBlocked()) return "OpenAlex's free daily allowance for searches is used up. Links and suggestions still work; add a free OpenAlex key in Settings, or try again after midnight UTC.";
  return "";
}
