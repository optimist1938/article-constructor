// The "+ source" field on each claim card, with suggestions while typing.
// Suggestions come from two places: papers already cited on the map (also found by the name someone gave them, so a
// renamed paper works like a tag) and OpenAlex autocomplete (free, one request per pause in typing).
// Enter adds: the highlighted suggestion; else a pasted link or id; else a typed title found in OpenAlex; else the
// text as a free-text source. "Source · note" (or " | ", " — ", " - ") adds a note to the source.
// The same list also serves "@" in a comment (mentionInput): typing @ and part of a title, an author or a name mentions
// a paper, from the map or from OpenAlex.

import { h, toast } from "../ui/dom.js";
import { store, act } from "../state/store.js";
import { allClaims, claimRef, secName } from "../state/model.js";
import { parsePaper, paperRef, citeWho, venueShort, normTitle } from "./parse.js";
import { autocomplete, workMeta, findByText, netMsg } from "./openalex.js";
import { lookupPaper } from "./chips.js";

// Papers on the map: cited on a claim, or mentioned in a comment. `names` are all the names the paper was given
// (a renamed chip, the name of a mention); each one finds the paper, so a paper can be called by any of them.
function mapPapers() {
  const seen = new Map();
  const note = (ev, name) => {
    if (!paperRef(ev.src)) return;
    const o = seen.get(ev.src) || { src: ev.src, meta: null, label: "", names: [], onMap: true };
    if (ev.meta && !o.meta) o.meta = ev.meta;
    if (name && !o.names.includes(name) && name !== (o.meta && o.meta.title)) o.names.push(name);
    seen.set(ev.src, o);
  };
  for (const x of allClaims(store.S)) {
    for (const ev of x.evidence || []) { note(ev, ev.label); if (ev.label && !seen.get(ev.src)?.label) seen.get(ev.src).label = ev.label; }
    for (const r of x.noteRefs || []) note(r, r.at);
  }
  for (const sec of store.S.sections) for (const r of sec.noteRefs || []) note(r, r.at);
  for (const o of seen.values()) o.hay = normTitle(o.names.join(" ") + " " + (o.meta ? o.meta.title + " " + (o.meta.authors || []).join(" ") + " " + venueShort(o.meta.venue) + " " + o.meta.year : o.src));
  return [...seen.values()];
}
const knownPaper = src => mapPapers().find(o => o.src === src && o.meta) || null;
// A suggestion -> a new evidence item. Online suggestions carry only a sketch of the details; the full ones are looked up.
function paperEv(o, note) {
  const ev = { src: o.src, note: note || "" };
  if (o.meta && !o.partial && !(o.online && !o.meta.venue)) ev.meta = JSON.parse(JSON.stringify(o.meta));
  if (o.label) ev.label = o.label;
  return ev;
}
function rankPapers(q) {
  const qn = normTitle(q), toks = qn.split(" ").filter(Boolean); if (!toks.length) return [];
  const pp = parsePaper(q);
  if (pp) { const k = knownPaper(pp); return k ? [Object.assign({}, k, { strong: true })] : []; }
  const out = [];
  for (let o of mapPapers()) {
    const words = " " + o.hay + " ";
    if (!toks.every(tk => words.includes(" " + tk))) continue;
    // Found through one of its names: suggest the paper under that name.
    const named = o.names.find(nm => normTitle(nm).startsWith(qn)) || o.names.find(nm => toks.every(tk => (" " + normTitle(nm) + " ").includes(" " + tk)));
    if (named) o = { ...o, label: named };
    const title = normTitle(o.meta ? o.meta.title : ""), lab = normTitle(o.label);
    let sc = toks.length;
    if (title.startsWith(qn) || lab.startsWith(qn)) sc += 4;
    if (title.includes(qn) || lab.includes(qn)) sc += 2;
    const strong = qn.length >= 4 && (lab === qn || title === qn || (toks.length >= 3 && title.includes(qn) && qn.length >= 0.6 * title.length));
    out.push(Object.assign({}, o, { score: sc, strong }));
  }
  return out.sort((x, y) => y.score - x.score).slice(0, 5);
}

// ---------- the suggestion list ----------
// `onPick` is set while the list serves an @mention: choosing a row calls it instead of pressing Enter in the field.
const sugg = { el: null, input: null, items: [], k: -1, pending: false, seq: 0, timer: 0, onPick: null, sections: false };
// Sections for "@" in a comment: a bare "@" lists them all (they come first); typed letters find a section by its
// number ("3", "§3", "1.2", "A") or by words of its title.
function rankSections(q) {
  const S = store.S, qn = normTitle(q.replace(/^§/, "")), num = q.replace(/^§/, "").trim().toLowerCase();
  const all = S.sections.map(sec => ({ sec: sec.id, src: "sec:" + sec.id, name: secName(S, sec), lab: secName(S, sec).split(" ")[0].replace(/^§/, "").toLowerCase(), t: normTitle(sec.title) }));
  if (!q.trim()) return all;
  return all.filter(o => (num && o.lab === num) || (qn && qn.split(" ").every(tk => (" " + o.t).includes(" " + tk))))
    .sort((a, b) => (b.lab === num) - (a.lab === num)).slice(0, 4);
}
function showSugg(input, query) {
  const q = query != null ? query.trim() : input.value.trim().replace(/\s[·|—-]\s.*$/, "");
  sugg.input = input;
  if (q.length < 2 && !sugg.onPick) return closeSugg();
  // A bare "@" lists the papers already on the map.
  sugg.items = q.length < 2 ? mapPapers().slice(0, 8) : rankPapers(q); sugg.k = -1;
  // In a comment on the structure sections come first; in a claim's comment, after the papers and only once typed.
  if (sugg.onPick && sugg.sections === "first") sugg.items = [...rankSections(q), ...sugg.items].slice(0, q.trim() ? 8 : 12);
  else if (sugg.onPick && sugg.sections && q.trim()) sugg.items = [...sugg.items.slice(0, 6), ...rankSections(q).slice(0, 2)];
  if (q.length < 2) { clearTimeout(sugg.timer); sugg.pending = false; paintSugg(input, q); return; }
  clearTimeout(sugg.timer);
  sugg.pending = q.length >= 3 && !parsePaper(q) && !netMsg().startsWith("OpenAlex cannot");
  if (sugg.pending) {
    const seq = ++sugg.seq;
    sugg.timer = setTimeout(async () => {
      const list = await autocomplete(q).catch(() => []);
      if (seq !== sugg.seq || sugg.input !== input || document.activeElement !== input) return;
      const have = new Set(sugg.items.flatMap(o => [o.src, normTitle(o.meta && o.meta.title)]));
      const onMap = new Map(mapPapers().map(o => [o.src.toLowerCase(), o]));
      sugg.items = [...sugg.items, ...list.filter(o => !have.has(o.src) && !have.has(normTitle(o.meta.title)))
        .map(o => onMap.get(o.src.toLowerCase()) || { ...o, meta: { ...o.meta }, online: true, partial: true })].slice(0, 8);
      sugg.pending = false; paintSugg(input, q);
      // Autocomplete has no venue or year: fetch each suggestion's full record (free, cached) and repaint as they arrive.
      for (const o of sugg.items.filter(x => x.partial && x.oa)) {
        workMeta(o.oa).then(m => {
          if (!m || seq !== sugg.seq || !sugg.items.includes(o)) return;
          o.meta = m; o.partial = false;
          if (document.activeElement === input) paintSugg(input, q);
        }).catch(() => {});
      }
    }, 220);
  }
  paintSugg(input, q);
}
function paintSugg(input, q) {
  if (!sugg.el) {
    sugg.el = h("div", { class: "sugg", role: "listbox", id: "sugg-list" });
    sugg.el.addEventListener("mousedown", e => e.preventDefault());
    document.body.append(sugg.el);
  }
  input.setAttribute("aria-expanded", "true"); input.setAttribute("aria-controls", "sugg-list");
  const rows = sugg.items.map((o, i) => {
    if (o.sec) return h("div", { class: "sg-item", role: "option", id: "sg-" + i, "aria-selected": String(i === sugg.k),
        onclick: () => { sugg.k = i; pickMention(); }, onmousemove: () => setSugg(i) },
      h("div", { class: "sg-title" }, o.name), h("div", { class: "sg-meta" }, "Section"));
    const m = o.meta || {}, who = m.authors && m.authors.length ? citeWho({ authors: m.authors }) : "";
    // No badge until the full record says where the paper appeared; "arXiv" only for a preprint known to have no venue.
    const vs = venueShort(m.venue) || (!o.partial && String(o.src).startsWith("arXiv:") ? "arXiv" : "");
    return h("div", { class: "sg-item", role: "option", id: "sg-" + i, "aria-selected": String(i === sugg.k),
        onclick: () => { sugg.k = i; if (sugg.onPick) pickMention(); else input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); },
        onmousemove: () => setSugg(i) },
      h("div", { class: "sg-title" }, o.label ? h("span", { class: "sg-label" }, o.label) : null, m.title || o.src),
      h("div", { class: "sg-meta" }, [who, vs, m.year].filter(Boolean).join(" · "), o.onMap ? h("span", { class: "sg-on" }, "on the map") : null));
  });
  const verb = sugg.onPick ? "mention" : "add";
  const hint = sugg.onPick && !rows.length && !sugg.pending ? (q.length < 2 ? "Type part of a paper title or an author to mention it" : netMsg() || "No paper matches")
    : rows.length ? (sugg.pending ? `Searching for more papers… · ↑↓ to choose · Enter to ${verb}` : `↑↓ to choose · Enter to ${verb}`)
    : sugg.pending ? "Searching papers…"
    : parsePaper(q) ? "Enter adds the link; its details are filled in from OpenAlex."
    : netMsg() || "No paper matches. Enter looks the title up, or adds it as a text source.";
  // A separate row under the list (not one of its choices): add the text as your own idea instead.
  const idea = !sugg.onPick && q.length >= 2 && h("div", { class: "sg-idea",
      onclick: () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true })) },
    `＋ Add “${q}” as my own idea`, h("span", { class: "sg-meta" }, " · Shift+Enter"));
  sugg.el.replaceChildren(...rows, h("div", { class: "sg-hint" }, hint), idea || "");
  const r = input.getBoundingClientRect(), W = Math.min(460, innerWidth - 24);
  sugg.el.style.width = W + "px";
  sugg.el.style.left = Math.max(12, Math.min(r.left, innerWidth - W - 12)) + "px";
  sugg.el.classList.add("on");
  const H = sugg.el.offsetHeight, below = r.bottom + 6 + H < innerHeight || r.top < H + 12;
  sugg.el.style.top = (below ? r.bottom + 6 : r.top - H - 6) + "px";
}
function setSugg(i) {
  sugg.k = i;
  sugg.el.querySelectorAll(".sg-item").forEach((el, j) => el.setAttribute("aria-selected", String(j === i)));
  if (sugg.input) sugg.input.setAttribute("aria-activedescendant", i >= 0 ? "sg-" + i : "");
}
function moveSugg(d) { const n = sugg.items.length; setSugg(sugg.k < 0 ? (d > 0 ? 0 : n - 1) : (sugg.k + d + n) % n); sugg.el.querySelector(`#sg-${sugg.k}`)?.scrollIntoView({ block: "nearest" }); }
export function closeSugg() {
  clearTimeout(sugg.timer); sugg.seq++;
  if (sugg.el) sugg.el.classList.remove("on");
  if (sugg.input) { sugg.input.setAttribute("aria-expanded", "false"); sugg.input.removeAttribute("aria-activedescendant"); }
  sugg.items = []; sugg.k = -1; sugg.pending = false; sugg.onPick = null;
}
addEventListener("scroll", () => closeSugg(), { passive: true });

// ---------- @mentions in a comment ----------
// The name a mention shows: the name someone gave the paper on the map, else its title, else "Author et al. 2017".
// It can be renamed afterwards (see commentNodes in grid/sheet.js).
export function mentionLabel(o) {
  const m = o.meta || {};
  if (o.label) return o.label;
  if (m.title) return m.title;
  const who = m.authors && m.authors.length ? citeWho(m) : "";
  if (who) return who + (m.year ? " " + m.year : "");
  return paperRef(o.src)?.id || o.src;
}
function pickMention() {
  const o = sugg.items[sugg.k] || sugg.items[0], fn = sugg.onPick;
  closeSugg(); if (o && fn) fn(o);
}
// Wire "@" into a comment editor (a contenteditable element). `makeTag(ref)` builds the tag element for a chosen
// paper; it goes in place of "@query", followed by a space, and an input event is sent so the comment is saved.
// With `sections` (true, or "first" to list them before the papers), "@" also mentions a section:
// { src: "sec:<id>", at: "§3 Method" }.
export function mentionInput(field, makeTag, { sections = false } = {}) {
  const atQuery = () => {
    const sl = getSelection(); if (!sl.rangeCount || !sl.isCollapsed) return null;
    const n = sl.anchorNode;
    if (!n || n.nodeType !== 3 || !field.contains(n) || n.parentElement.closest(".mention")) return null;
    const m = n.data.slice(0, sl.anchorOffset).match(/(?:^|[\s ])@([^@\n]{0,60})$/);
    return m ? { node: n, q: m[1].replace(/ /g, " "), from: sl.anchorOffset - m[1].length - 1, to: sl.anchorOffset } : null;
  };
  field.addEventListener("input", () => {
    const a = atQuery();
    if (!a) { if (sugg.input === field && sugg.onPick) closeSugg(); return; }
    sugg.sections = sections;
    sugg.onPick = o => {
      const ref = o.sec ? { src: o.src, at: o.name } : paperEv(o, ""); delete ref.note; if (!o.sec) ref.at = mentionLabel(o);
      const tag = makeTag(ref), space = document.createTextNode(" ");
      const r = document.createRange(); r.setStart(a.node, a.from); r.setEnd(a.node, Math.min(a.to, a.node.length));
      r.deleteContents(); r.insertNode(space); r.insertNode(tag);
      const sl = getSelection(), c = document.createRange(); c.setStartAfter(space); c.collapse(true); sl.removeAllRanges(); sl.addRange(c);
      field.focus();
      field.dispatchEvent(new Event("input", { bubbles: true }));
      if (!o.sec && !ref.meta) lookupPaper(ref.src);
    };
    showSugg(field, a.q);
  });
  // Capture phase: the list's keys run before the editor's own (Enter would otherwise add a line break).
  field.addEventListener("keydown", e => {
    if (!(sugg.el && sugg.input === field && sugg.onPick)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { if (sugg.items.length) { e.preventDefault(); moveSugg(e.key === "ArrowDown" ? 1 : -1); } return; }
    if (e.key === "Escape") { e.preventDefault(); closeSugg(); return; }
    if ((e.key === "Enter" || e.key === "Tab") && sugg.items.length) { e.preventDefault(); pickMention(); }
  }, true);
  field.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== field && sugg.input === field) closeSugg(); }, 120));
  // A tag's name is edited in a mode of its own, so the end of the name and the place just after the tag are never
  // confused. Clicking the name (or Backspace into it) starts editing it, shown by an outline: typing at its end then
  // lengthens the name. Enter, Escape or → at its end finishes, as does moving the cursor away; typing at the edge of
  // a tag that is not being edited goes outside it.
  let editing = null;
  const edit = t => {
    if (t && !t.isContentEditable) t = null;   // a section tag has no name of its own to edit
    if (editing === t) return;
    if (editing) { editing.classList.remove("editing"); editing.removeAttribute("title"); }
    editing = t;
    if (t) { t.classList.add("editing"); t.title = "Editing the name · Enter or → to finish"; }
  };
  const finish = () => {
    const t = editing; edit(null);
    if (!t || !t.isConnected) return;
    const r = document.createRange(); r.setStartAfter(t); r.collapse(true);
    const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r);
  };
  const check = () => { if (editing && caretTag(field)?.tag !== editing) edit(null); };
  field.addEventListener("beforeinput", e => {
    if (e.defaultPrevented) return;
    const at = caretTag(field);
    if (e.inputType === "deleteContentBackward") { if (at && !at.atStart) edit(at.tag); return; }
    if (e.inputType !== "insertText" || !e.data || !at) return;
    if (!at.atStart && !at.atEnd) { edit(at.tag); return; }       // inside the name: the browser types it there
    if (at.tag === editing && at.atEnd) { growName(field, at.tag, e.data); e.preventDefault(); return; }
    if (at.tag !== editing) { leaveMention(field, at, e.data); e.preventDefault(); }
  });
  // Capture phase, after the list's keys: Enter must not also add a line break.
  field.addEventListener("keydown", e => {
    if (!editing || e.defaultPrevented) return;
    if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); finish(); return; }
    if (e.key === "ArrowRight" && caretTag(field)?.atEnd) { e.preventDefault(); finish(); }
  }, true);
  field.addEventListener("click", e => {
    const t = e.target.closest && e.target.closest(".mention");
    if (t && field.contains(t) && t.isContentEditable) edit(t); else check();
  });
  field.addEventListener("keyup", check);
  field.addEventListener("blur", () => edit(null));
}

// Where the cursor is beside a mention tag in `field`: { tag, atStart, atEnd } (both false inside the name), or null.
// Right after a tag (between nodes, or at the start of the text that follows it) counts as its end.
function caretTag(field) {
  const sl = getSelection();
  if (!sl.rangeCount || !sl.isCollapsed) return null;
  let n = sl.anchorNode, off = sl.anchorOffset;
  if (!n || !field.contains(n)) return null;
  const isTag = x => x && x.nodeType === 1 && x.classList.contains("mention");
  if (n.nodeType === 1 && off > 0 && isTag(n.childNodes[off - 1])) { n = n.childNodes[off - 1]; off = n.childNodes.length; }
  else if (n.nodeType === 3 && off === 0 && isTag(n.previousSibling) && !n.parentElement.closest(".mention")) { n = n.previousSibling; off = n.childNodes.length; }
  const tag = (n.nodeType === 1 ? n : n.parentElement).closest(".mention");
  if (!tag || !field.contains(tag)) return null;
  const before = document.createRange(); before.selectNodeContents(tag); before.setEnd(n, off);
  const s = before.toString();
  return { tag, atStart: s === "", atEnd: s === tag.textContent };
}
// Spaces as no-break spaces, so a space typed at the end of a line is drawn and the cursor stays after it.
const nb = text => text.replace(/ /g, "\u00a0");
// Put `text` just outside the tag, on the side the cursor is at.
function leaveMention(field, at, text) {
  const t = nb(text), sl = getSelection(), tag = at.tag;
  let node;
  if (at.atEnd) {
    node = tag.nextSibling;
    if (node && node.nodeType === 3) node.insertData(0, t); else { node = document.createTextNode(t); tag.after(node); }
    sl.collapse(node, t.length);
  } else {
    node = tag.previousSibling;
    if (node && node.nodeType === 3) node.appendData(t); else { node = document.createTextNode(t); tag.before(node); }
    sl.collapse(node, node.length);
  }
  field.dispatchEvent(new Event("input", { bubbles: true }));
}
// Add `text` to the end of the tag's name.
function growName(field, tag, text) {
  let node = tag.lastChild;
  if (!node || node.nodeType !== 3) { node = document.createTextNode(""); tag.append(node); }
  node.appendData(nb(text));
  getSelection().collapse(node, node.length);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

// The "+" field of claim `c`. `refocus(cid)` puts the cursor back into the field after the card re-renders.
export function sourceInput(c, refocus) {
  return h("input", { class: "evadd", id: "ev-" + c.id, placeholder: "+", autocomplete: "off",
    role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false",
    "aria-label": "Add a source: type part of a paper title, an author, a name you gave a paper, a link, or a report name", title: "Add a source",
    onfocus: e => { e.target.placeholder = "Type a paper title, author or link, or a report name"; },
    onblur: e => { e.target.placeholder = "+"; setTimeout(() => { if (document.activeElement !== e.target) closeSugg(); }, 120); },
    oninput: e => showSugg(e.target),
    onkeydown: e => {
      if (sugg.el && sugg.input === e.target && sugg.items.length) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); moveSugg(e.key === "ArrowDown" ? 1 : -1); return; }
        if (e.key === "Escape") { e.preventDefault(); closeSugg(); return; }
      }
      if (e.key !== "Enter" || !e.target.value.trim()) return;
      e.preventDefault();
      const raw = e.target.value.trim(), cut = raw.search(/\s[·|—-]\s/);
      const ev = cut > 0 ? { src: raw.slice(0, cut).trim(), note: raw.slice(cut + 3).trim() } : { src: raw, note: "" };
      // Shift+Enter (or the row under the list): add the text as your own idea. Plain Enter is unchanged.
      if (e.shiftKey) {
        closeSugg(); const cc = claimRef(store.S, c.id)?.c; if (!cc) return;
        act(() => cc.evidence.push({ ...ev, idea: true })); refocus(c.id); return;
      }
      const add = x => {
        closeSugg(); const cc = claimRef(store.S, c.id)?.c; if (!cc) return;
        act(() => cc.evidence.push(x)); refocus(c.id);
        if (paperRef(x.src) && !x.meta) lookupPaper(x.src);
      };
      // 1. A highlighted suggestion, or a top suggestion that clearly is what was typed.
      const pick = sugg.input === e.target ? (sugg.items[sugg.k] || (sugg.items[0] && sugg.items[0].strong ? sugg.items[0] : null)) : null;
      if (pick) { add(paperEv(pick, ev.note)); return; }
      // 2. A link or id: papers already on the map get their details at once.
      const pp = parsePaper(ev.src);
      if (pp) { const known = knownPaper(pp); add(known ? paperEv(known, ev.note) : { src: pp, note: ev.note }); return; }
      // 3. Short text is a free-text source; a longer text is looked up as a title or a pasted reference.
      if (normTitle(ev.src).split(" ").length < 3) { add(ev); return; }
      const inp = e.target; inp.disabled = true; inp.value = ""; inp.placeholder = "Searching for the paper…"; closeSugg();
      findByText(ev.src).catch(() => null).then(f => {
        inp.disabled = false; inp.placeholder = "+";
        if (f) { add({ src: f.src, note: ev.note, meta: f.meta }); toast("Found: " + f.meta.title); }
        else { add(ev); toast(netMsg() || "No matching paper found, so it was added as a text source"); }
      });
    } });
}
