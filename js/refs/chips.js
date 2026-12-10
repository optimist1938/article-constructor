// Reference chips on a claim card: a paper shows as "Author et al. 2017" with a venue badge, opens a reference card
// on hover, can be renamed, and can be dragged to reorder or onto another claim to move it.
// An evidence item is { src, note, label?, meta? }; `label` is a name someone typed in place of the paper title,
// `meta` is { title, authors, year, venue, url } filled in from OpenAlex (or written by hand / by the Claude skill).

import { h, toast, pencilIcon } from "../ui/dom.js";
import { store, act, quietAct } from "../state/store.js";
import { allClaims, allNotes, claimRef } from "../state/model.js";
import { paperRef, citeWho, venueShort } from "./parse.js";
import { lookupMeta, netMsg } from "./openalex.js";

const lookState = new Map(); // src -> "busy" | "failed"

// Fill in paper details for every evidence item (and every @mention in a comment) with this `src` that has none yet.
export async function lookupPaper(src) {
  const p = paperRef(src); if (!p || lookState.has(src)) return;
  lookState.set(src, "busy");
  let meta = null;
  try { meta = await lookupMeta(p); } catch (e) {}
  if (!meta) {
    lookState.set(src, "failed");
    if (refEl && refEl.dataset.src === src) refEl.classList.remove("on");
    for (const el of document.querySelectorAll(".cite[data-src]")) if (el.dataset.src === src && !el.classList.contains("renamed")) el.querySelector(".cite-who").textContent = p.id;
    return;
  }
  lookState.delete(src);
  quietAct(() => { for (const ev of [...allClaims(store.S).flatMap(x => x.evidence || []), ...allNotes(store.S).flatMap(x => x.noteRefs || [])]) if (ev.src === src && !ev.meta) ev.meta = JSON.parse(JSON.stringify(meta)); });
}

// Group colours for reference chips. A colour belongs to the one chip it was given on: the same paper cited on another
// claim, or mentioned in a comment, keeps its own colour. Stored as `color` on the evidence item.
export const GROUPS = ["red", "orange", "yellow", "green", "teal", "blue", "violet", "pink"];
function setColor(ev, color) { act(() => { if (color) ev.color = color; else delete ev.color; }); }
let palEl = null;
function closePalette() { if (palEl) { palEl.remove(); palEl = null; removeEventListener("pointerdown", palAway, true); } }
const palAway = e => { if (palEl && !palEl.contains(e.target)) closePalette(); };
function openPalette(anchor, ev) {
  closePalette(); hideRef(true);
  const cur = ev.color || "";
  palEl = h("div", { class: "palette", role: "menu", "aria-label": "Group colour" },
    ...GROUPS.map(g => h("button", { class: "pal" + (g === cur ? " on" : ""), role: "menuitem", style: `--g:var(--g-${g})`, title: g[0].toUpperCase() + g.slice(1), "aria-label": g,
      onclick: () => { closePalette(); setColor(ev, g); } })),
    h("button", { class: "pal none" + (cur ? "" : " on"), role: "menuitem", title: "No colour", "aria-label": "No colour", onclick: () => { closePalette(); setColor(ev, ""); } }, "×"));
  document.body.append(palEl);
  const r = anchor.getBoundingClientRect(), W = palEl.offsetWidth;
  palEl.style.left = Math.round(Math.max(8, Math.min(innerWidth - W - 8, r.left - 6))) + "px";
  palEl.style.top = Math.round(r.bottom + 6 + palEl.offsetHeight < innerHeight ? r.bottom + 6 : r.top - palEl.offsetHeight - 6) + "px";
  setTimeout(() => addEventListener("pointerdown", palAway, true));
}
addEventListener("keydown", e => { if (e.key === "Escape") closePalette(); });
addEventListener("scroll", () => closePalette(), { passive: true });

// The paper references of a claim, in lines: items with the same `line` that follow each other share a line;
// an item without `line` has a line of its own. Drag a chip beside another to put them on one line.
export function citeBlock(c) {
  const papers = c.evidence.map((ev, k) => ({ ev, k })).filter(x => paperRef(x.ev.src) || x.ev.idea);
  if (!papers.length) return null;
  const lines = [];
  for (const x of papers) { const last = lines.at(-1); if (last && x.ev.line != null && last.line === x.ev.line) last.items.push(x); else lines.push({ line: x.ev.line, items: [x] }); }
  return h("div", { class: "cites" }, ...lines.map(L => h("div", { class: "cite-line" }, ...L.items.map(x => paperRef(x.ev.src) ? citeChip(c, x.ev, x.k) : ideaChip(c, x.ev, x.k)))));
}

export function citeChip(c, ev, k) {
  const p = paperRef(ev.src), m = ev.meta;
  if (!m && !lookState.has(ev.src)) lookupPaper(ev.src);
  const vs = ev.venue || m && venueShort(m.venue);
  const mark = vs ? h("span", { class: "cite-mark venue" }, vs) : h("span", { class: "cite-mark" }, p.kind === "arxiv" ? "arXiv" : p.kind === "oa" ? "OpenAlex" : "DOI");
  const link = h("a", { href: m && m.url || p.url, target: "_blank", rel: "noopener",
      "aria-label": m ? `${m.title}, ${citeWho(m)} ${m.year}${ev.venue || m.venue ? ", " + (ev.venue || m.venue) : ""} (opens in a new tab)` : p.label },
    h("span", { class: "cite-who" }, ev.label || (m ? m.title || citeWho(m) : lookState.get(ev.src) === "busy" ? "Looking up…" : p.id)),
    m && h("span", { class: "cite-yr" }, m.year));
  link.draggable = false;
  const chip = h("span", { class: "cite" + (m || ev.label ? "" : " pending") + (ev.label ? " renamed" : ""), "data-src": ev.src, "data-cid": c.id,
      "data-g": ev.color || null, style: ev.color ? `--g:var(--g-${ev.color})` : null,
      onpointerdown: e => citeDrag(e, c, ev, chip) }, mark, link,
    ev.note && h("span", { class: "cite-note" }, ev.note),
    h("button", { class: "cite-edit cite-color", "aria-label": "Group colour", title: "Colour: group this reference with others",
      onclick: e => openPalette(e.currentTarget, ev) }, h("i", {})),
    h("button", { class: "cite-edit", "aria-label": "Rename this source", title: "Rename (leave empty to show the paper title)",
      onclick: () => renameCite(c, ev, link) }, pencilIcon()),
    h("button", { "aria-label": "Remove source", onclick: () => { hideRef(true); act(() => c.evidence.splice(k, 1)); } }, "×"));
  // Hover: a small label with the paper's full name. The full card (authors, links) opens on a click of the venue mark.
  chip._ev = ev;
  const tip = () => showTip(link, m && m.title ? m.title + (m.year ? ` (${m.year})` : "") : p.label);
  link.addEventListener("mouseenter", tip); link.addEventListener("focus", tip);
  link.addEventListener("mouseleave", hideTip); link.addEventListener("blur", hideTip);
  mark.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); hideTip(); refEl && refEl.classList.contains("on") && refEl.dataset.src === ev.src ? hideRef(true) : showRef(chip, ev, p, () => editVenue(c, ev, mark, m && venueShort(m.venue))); });
  // The badge sits outside the link: on claude.ai a click inside a link opens it before the page can stop it.
  mark.title = "Details and venue"; mark.tabIndex = 0; mark.setAttribute("role", "button");
  mark.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); mark.click(); } });
  chip.addEventListener("mouseleave", () => hideRef());
  return chip;
}

// Drag a reference. Over a line of references: it joins that line, before or after the chip under the pointer.
// Above, between or below lines: it gets a line of its own there. Onto another claim card: it moves to that claim.
function citeDrag(e, c, ev, chip) {
  if (e.button !== 0 || e.target.closest("button, input")) return;
  const x0 = e.clientX, y0 = e.clientY;
  let on = false, ghost = null, bar = null, drop = null;
  const move = m => {
    if (!on) {
      if (Math.hypot(m.clientX - x0, m.clientY - y0) < 6) return;
      on = true; hideRef(true); closePalette(); chip.classList.add("dragging");
      const r = chip.getBoundingClientRect();
      ghost = chip.cloneNode(true); ghost.classList.add("cite-ghost"); ghost.style.width = r.width + "px"; document.body.append(ghost);
      bar = h("div", { class: "cite-bar" }); document.body.append(bar);
      document.body.classList.add("citedragging");
    }
    m.preventDefault();
    ghost.style.left = m.clientX + 10 + "px"; ghost.style.top = m.clientY - 10 + "px";
    ghost.style.display = "none"; const under = document.elementFromPoint(m.clientX, m.clientY); ghost.style.display = "";
    const card = under && under.closest(".claim");
    document.querySelectorAll(".claim.cite-target").forEach(x => x !== card && x.classList.remove("cite-target"));
    drop = null; bar.style.display = "none";
    if (!card || !card.dataset.cid) return;
    card.classList.add("cite-target");
    // The card's lines as lists of sources, without the dragged chip; empty lines are left out.
    const lineEls = [...card.querySelectorAll(".cites .cite-line")]
      .map(el => ({ el, chips: [...el.querySelectorAll(".cite")].filter(x => x !== chip) })).filter(L => L.chips.length);
    const lines = lineEls.map(L => L.chips.map(x => x._ev));   // the chips' own items: the same paper may be cited twice
    const show = (l, t, w, hgt) => Object.assign(bar.style, { display: "block", left: l + "px", top: t + "px", width: w + "px", height: hgt + "px" });
    if (!lineEls.length) {
      drop = { cid: card.dataset.cid, lines: [[ev]] };
      const r = card.querySelector(".cbody").getBoundingClientRect(); show(r.left, r.bottom - 2, 60, 3); return;
    }
    const rects = lineEls.map(L => L.el.getBoundingClientRect()), y = m.clientY;
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i], band = Math.min(6, r.height * 0.25);
      if (y < r.top + band) { lines.splice(i, 0, [ev]); show(r.left, r.top - 4, 60, 3); drop = { cid: card.dataset.cid, lines }; return; }
      if (y <= r.bottom - band || (i === rects.length - 1 && y <= r.bottom)) {
        const cs = lineEls[i].chips; let k = 0;
        for (const x of cs) { const q = x.getBoundingClientRect(); if (m.clientX > q.left + q.width / 2) k++; }
        lines[i].splice(k, 0, ev);
        const q = cs[k] ? cs[k].getBoundingClientRect() : cs[k - 1].getBoundingClientRect(), x = cs[k] ? q.left - 4 : q.right + 2;
        show(x, q.top, 3, q.height); drop = { cid: card.dataset.cid, lines }; return;
      }
      if (i === rects.length - 1 || y < (r.bottom + rects[i + 1].top) / 2) {
        lines.splice(i + 1, 0, [ev]); show(r.left, r.bottom + 1, 60, 3); drop = { cid: card.dataset.cid, lines }; return;
      }
    }
  };
  const up = () => {
    removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
    if (!on) return;
    ghost.remove(); bar.remove(); chip.classList.remove("dragging"); document.body.classList.remove("citedragging");
    document.querySelectorAll(".claim.cite-target").forEach(x => x.classList.remove("cite-target"));
    // swallow the click that follows the drag, so the link does not open
    const eat = k => { k.preventDefault(); k.stopPropagation(); };
    addEventListener("click", eat, { capture: true, once: true }); setTimeout(() => removeEventListener("click", eat, true), 300);
    if (!drop) return;
    const to = claimRef(store.S, drop.cid)?.c;
    if (!to) return;
    act(() => {
      const from = claimRef(store.S, c.id)?.c; if (!from) return;
      const k = from.evidence.indexOf(ev); if (k < 0) return;
      from.evidence.splice(k, 1);
      placeLines(to, drop.lines.map(l => l.filter(x => x === ev || to.evidence.includes(x))));
    });
  };
  addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
}
// Put a claim's paper references in the given lines (lists of evidence items). Free-text sources keep their order.
// Items alone on their line get no `line`; items sharing one get its number.
function placeLines(cl, lines) {
  lines = lines.filter(l => l.length);
  const papers = new Set(lines.flat());
  lines.forEach((l, i) => l.forEach(x => { if (l.length > 1) x.line = i; else delete x.line; }));
  cl.evidence = [...cl.evidence.filter(x => !papers.has(x) && !paperRef(x.src) && !x.idea), ...lines.flat()];
}

// An idea chip: your own idea, added on purpose (Shift+Enter in the + field, or the list's last row), stored with
// `idea: true`. It looks like a paper chip, with a badge you choose: click the badge to type a venue (ICML, NeurIPS,
// "workshop"…); with none it reads "idea". No paper is behind it, so no lookup and no card; hovering shows its full name.
const VENUES = ["ICML", "NeurIPS", "ICLR", "CVPR", "ICCV", "ECCV", "AAAI", "IJCAI", "ACL", "EMNLP", "CoRL", "RSS", "ICRA", "IROS", "TPAMI", "JMLR", "arXiv", "Workshop", "Report", "Thesis"];
function ideaChip(c, ev, k) {
  const mark = h("span", { class: "cite-mark " + (ev.venue ? "venue" : "own"), title: "Choose where it appeared (click)" }, ev.venue || "idea");
  const name = h("span", { class: "cite-name" }, h("span", { class: "cite-who" }, ev.label || ev.src));
  const chip = h("span", { class: "cite idea" + (ev.label ? " renamed" : ""), "data-src": ev.src, "data-cid": c.id,
      "data-g": ev.color || null, style: ev.color ? `--g:var(--g-${ev.color})` : null,
      onpointerdown: e => citeDrag(e, c, ev, chip) }, mark, name,
    ev.note && h("span", { class: "cite-note" }, ev.note),
    h("button", { class: "cite-edit cite-color", "aria-label": "Group colour", title: "Colour: group this reference with others",
      onclick: e => openPalette(e.currentTarget, ev) }, h("i", {})),
    h("button", { class: "cite-edit", "aria-label": "Rename this idea", title: "Rename (leave empty to show the text you typed)",
      onclick: () => renameCite(c, ev, name) }, pencilIcon()),
    h("button", { "aria-label": "Remove idea", onclick: () => { hideTip(); act(() => c.evidence.splice(k, 1)); } }, "×"));
  chip._ev = ev;
  name.addEventListener("mouseenter", () => showTip(name, (ev.label || ev.src) + (ev.venue ? " · " + ev.venue : "")));
  name.addEventListener("mouseleave", hideTip);
  mark.addEventListener("click", e => { e.stopPropagation(); hideTip(); editVenue(c, ev, mark); });
  return chip;
}
function editVenue(c, ev, mark, found) {
  let list = document.getElementById("venue-list");
  if (!list) { list = h("datalist", { id: "venue-list" }, ...VENUES.map(v => h("option", { value: v }))); document.body.append(list); }
  const inp = h("input", { class: "cite-in venue-in", list: "venue-list", "aria-label": "Venue: conference, journal, workshop…", value: ev.venue || "", placeholder: found || "venue" });
  inp.addEventListener("click", e => e.preventDefault()); // a paper's badge sits inside its link
  let done = false;
  const finish = save => {
    if (done) return; done = true;
    const v = inp.value.trim().slice(0, 24);
    if (!save || v === (ev.venue || "")) { inp.replaceWith(mark); return; }
    act(() => { if (v) ev.venue = v; else delete ev.venue; });
  };
  inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); finish(true); } if (e.key === "Escape") { e.preventDefault(); finish(false); } });
  inp.addEventListener("blur", () => finish(true));
  mark.replaceWith(inp); inp.focus(); inp.select();
}

// Inline rename: the chip's name turns into a text field. Enter or leaving the field saves; Escape cancels; empty restores the title.
function renameCite(c, ev, link) {
  hideRef(true);
  const title = ev.meta && ev.meta.title || (ev.idea ? ev.src : "");
  const inp = h("input", { class: "cite-in", "aria-label": "Name shown for this source", value: ev.label || title, placeholder: title || "Name" });
  let done = false;
  const finish = save => {
    if (done) return; done = true;
    if (!save) { inp.replaceWith(link); return; }
    const v = inp.value.trim(), label = v && v !== title ? v : "";
    if (label === (ev.label || "")) { inp.replaceWith(link); return; }
    act(() => { if (label) ev.label = label; else delete ev.label; });
  };
  inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); finish(true); } if (e.key === "Escape") { e.preventDefault(); finish(false); } });
  inp.addEventListener("blur", () => finish(true));
  link.replaceWith(inp); inp.focus(); inp.select();
}

// ---------- the name label shown on hover ----------
let tipEl = null, tipTimer = 0;
export function showTip(anchor, text) {
  clearTimeout(tipTimer);
  if (!text) return;
  tipTimer = setTimeout(() => {
    if (!anchor.isConnected || document.body.classList.contains("citedragging")) return;
    if (!tipEl) { tipEl = h("div", { class: "reftip", role: "tooltip" }); document.body.append(tipEl); }
    tipEl.textContent = text;
    tipEl.classList.add("on");
    const r = anchor.getBoundingClientRect(), W = tipEl.offsetWidth, H = tipEl.offsetHeight;
    tipEl.style.left = Math.max(8, Math.min(innerWidth - W - 8, r.left)) + "px";
    tipEl.style.top = (r.top - H - 6 > 8 ? r.top - H - 6 : r.bottom + 6) + "px";
  }, 450);
}
export function hideTip() { clearTimeout(tipTimer); tipEl && tipEl.classList.remove("on"); }
addEventListener("scroll", hideTip, { passive: true });
addEventListener("pointerdown", hideTip, true);

// ---------- the reference card, opened from a chip's venue mark ----------
let refEl = null, refTimer = 0;
export function showRef(anchor, ev, p, onVenue) {
  clearTimeout(refTimer);
  if (!refEl) {
    refEl = h("div", { class: "refcard", role: "tooltip" });
    refEl.addEventListener("mouseenter", () => clearTimeout(refTimer)); refEl.addEventListener("mouseleave", () => hideRef());
    document.body.append(refEl);
  }
  refEl.dataset.src = ev.src;
  const m = ev.meta, st = lookState.get(ev.src), a = m ? m.authors || [] : [];
  const links = [h("a", { href: p.url, target: "_blank", rel: "noopener" }, `${p.label} ↗`)];
  if (p.pdf) links.push(h("a", { href: p.pdf, target: "_blank", rel: "noopener" }, "PDF ↗"));
  if (m && m.url && m.url !== p.url) links.push(h("a", { href: m.url, target: "_blank", rel: "noopener" }, "Published version ↗"));
  refEl.classList.toggle("pub", !!(ev.venue || m && m.venue));
  refEl.replaceChildren(...[
    h("div", { class: "rc-top" }, h("span", { class: "rc-venue" }, ev.venue || (m && m.venue ? m.venue : p.kind === "arxiv" ? "arXiv preprint" : "Paper")),
      onVenue && h("button", { class: "rc-edit", "aria-label": "Change the venue", title: "Change the venue on the chip (leave empty to show the one found)",
        onclick: e => { e.stopPropagation(); hideRef(true); onVenue(); } }, pencilIcon()),
      m && h("span", {}, m.year)),
    h("div", { class: "rc-title" }, m ? m.title : st === "busy" ? "Looking the paper up…" : "Paper details not found"),
    ev.label && m && h("div", { class: "rc-auth" }, `Shown on the map as “${ev.label}”`),
    !m && st !== "busy" && h("div", { class: "rc-auth" }, netMsg() || "OpenAlex did not find this paper. The link still works."),
    m && a.length && h("div", { class: "rc-auth" }, a.length > 6 ? a.slice(0, 6).join(", ") + ", …" : a.join(", ")),
    ev.note && h("div", { class: "rc-note" }, ev.note),
    h("div", { class: "rc-links" }, ...links)].filter(Boolean));
  // Sit below (or above) the whole list of references, so the card never covers the chips next to this one.
  const r = anchor.getBoundingClientRect(), box = (anchor.closest(".cites") || anchor).getBoundingClientRect(), W = Math.min(360, innerWidth - 24);
  refEl.style.left = Math.max(12, Math.min(r.left, innerWidth - W - 12)) + "px";
  refEl.classList.add("on");
  const H = refEl.offsetHeight, below = box.bottom + 8 + H < innerHeight;
  refEl.style.top = (below ? box.bottom + 8 : Math.max(8, box.top - H - 8)) + "px";
}
export function hideRef(now) {
  clearTimeout(refTimer);
  const off = () => refEl && refEl.classList.remove("on");
  now ? off() : (refTimer = setTimeout(off, 180));
}
addEventListener("scroll", () => hideRef(true), { passive: true });

// Hover over a paper mentioned in a text field (claim, point, thesis): the paper's full name.
document.addEventListener("mouseover", e => {
  const m = e.target.closest && e.target.closest(".rich .mention[data-src]");
  if (!m || (e.relatedTarget && m.contains(e.relatedTarget))) return;
  const src = m.dataset.src, ev = [...allClaims(store.S).flatMap(c => c.evidence || []), ...allNotes(store.S).flatMap(x => x.noteRefs || [])].find(x => x.src === src && x.meta);
  const meta = ev && ev.meta, p = paperRef(src);
  showTip(m, meta && meta.title ? meta.title + (meta.year ? ` (${meta.year})` : "") : m.dataset.title || (p ? p.label : src));
  m.addEventListener("mouseleave", hideTip, { once: true });
});
