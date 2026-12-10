// Files a map points at but does not hold: photos, and drawings (their Excalidraw scene and an SVG picture of it).
// The map keeps only a file's id ("b…"), so it stays small enough for localStorage and for sharing; the files live in
// this browser's IndexedDB. An exported .json map carries its files inside it (see file.js), and importing it puts
// them back.
//
//   putBlob(blob)  -> Promise<id>       store a file
//   blobUrl(id)    -> Promise<url|null> an address an <img> can show (made once per id, kept while the page is open)
//   getBlob(id)    -> Promise<Blob|null>
//   blobIds(S)     -> the ids a map uses
// Files no map uses any more are removed when the app starts (see sweepBlobs), never while it runs, so undo can
// always bring a photo back.

import { uid } from "../state/model.js";
import { toast } from "../ui/dom.js";

const P = new URLSearchParams(location.search).get("store") === "test" ? "ac-test" : "ac";
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((ok, no) => {
    const r = indexedDB.open(P + "-files", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("files");
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  return dbp;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction("files", mode), st = t.objectStore("files"), r = fn(st);
    t.oncomplete = () => ok(r && r.result); t.onerror = () => no(t.error);
  });
}

// A shared map (storage/shared.js) also keeps its files online: { get(id), put(id, blob) }, or null.
// A file not in this browser is fetched from there (and kept here); a new file is sent there too.
let remote = null;
export function setRemoteFiles(r) { remote = r; }

// Files stored since the page opened: never swept, even before their map is saved.
const fresh = new Set();
export async function putBlob(blob, id = uid("b")) {
  fresh.add(id); await tx("readwrite", st => st.put(blob, id));
  if (remote) try { await remote.put(id, blob); } catch (e) { toast("Not shared: " + (e.message || "the file could not be sent") + ". Others will not see it."); }
  return id;
}
export async function getBlob(id) {
  const b = await tx("readonly", st => st.get(id)).catch(() => null);
  if (b || !remote) return b || null;
  const r = await remote.get(id).catch(() => null);
  if (r) { fresh.add(id); await tx("readwrite", st => st.put(r, id)).catch(() => {}); }
  return r;
}

// One object URL per id. Few are ever made (one per picture shown), so they are kept until the page closes.
// A file not found is looked for again next time (it may arrive with an imported map).
const asking = new Map(), made = new Map();
export const urlNow = id => made.get(id) || null;
export function blobUrl(id) {
  if (made.has(id)) return Promise.resolve(made.get(id));
  if (!asking.has(id)) asking.set(id, getBlob(id).then(b => {
    asking.delete(id); if (!b) return null;
    const u = URL.createObjectURL(b); made.set(id, u); return u;
  }));
  return asking.get(id);
}

export function blobIds(S) {
  const ids = new Set();
  for (const sec of S.sections) for (const c of sec.claims) {
    for (const o of [c, ...(c.images || [])]) for (const k of ["src", "thumb", "scene"]) if (typeof o[k] === "string") ids.add(o[k]);
  }
  return ids;
}

// Remove the files no saved map uses. `maps` is every map kept in this browser.
export async function sweepBlobs(maps) {
  const keep = new Set(maps.flatMap(S => [...blobIds(S)]));
  const all = await tx("readonly", st => st.getAllKeys()).catch(() => []);
  const gone = all.filter(id => !keep.has(id) && !fresh.has(id));
  if (gone.length) await tx("readwrite", st => { for (const id of gone) st.delete(id); });
  return gone.length;
}

// For export: { id: "data:…" } for every file the map uses. For import: the reverse.
export async function packBlobs(S) {
  const out = {};
  for (const id of blobIds(S)) {
    const b = await getBlob(id); if (!b) continue;
    out[id] = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); });
  }
  return out;
}
// "data:<type>;base64,…" -> Blob, without fetch (which a page's security policy may not allow for data: addresses).
function dataBlob(url) {
  const comma = url.indexOf(","), head = url.slice(5, comma), body = url.slice(comma + 1);
  const type = head.split(";")[0] || "application/octet-stream";
  if (!/;base64$/.test(head)) return new Blob([decodeURIComponent(body)], { type });
  const bin = atob(body), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}
export async function unpackBlobs(files) {
  for (const [id, url] of Object.entries(files || {})) {
    if (!/^b[a-z0-9]+$/.test(id) || typeof url !== "string" || !url.startsWith("data:")) continue;
    await putBlob(dataBlob(url), id);
  }
}
