// The open section: its title, point, and the grid of claim cards with their arrows.

import { h, toast, bubbleIcon } from "../ui/dom.js";
import { store, act, changed, undo, snapshot, endTyping } from "../state/store.js";
import { STATUS, SNAME, KINDS, uid, secById, allClaims, byName, claimRef, labelOf, parentOf, own, counts, claimNo, worstStatus, secName, figLabel } from "../state/model.js";
import { richField, richOf, plainField } from "../ui/richtext.js";
import { paperRef } from "../refs/parse.js";
import { mathField } from "../ui/math.js";
import { citeBlock, showTip, hideTip, hideRef } from "../refs/chips.js";
import { sourceInput, mentionInput } from "../refs/suggest.js";
import { startDrag, dragState } from "./drag.js";
import { drawArrows, watchClaims } from "./arrows.js";
import { tableCard, addTable } from "./table.js";
import { mediaCard, photoStrip, pickPhotos } from "./media.js";
import { newDrawing, drawingPainted } from "./draw.js";
import { deleteSection, addSubsection } from "../ui/panels.js";
import { els, select, focusField, paintRail, paintDial, paintQueue } from "../ui/render.js";
import { me, isMe, setMyName } from "../storage/me.js";
import { recordThreadEvent } from "../storage/notify.js";
import { same } from "../state/merge.js";

// Claims whose detail fields (where / what would fix it) are open for editing. View state, not saved.
// Closed, `where` shows as a tag in the card's meta row and `fix` as a line under the card.
// The claim's `note` is its comment, and `replies` the replies to it: a bubble under the card, shown whenever it is
// not empty (see commentBox).
const openDetails = new Set();
const expandedResolved = new Set();

export function paintMain(focusClaim) {
  const S = store.S, sec = secById(S, store.sel);
  if (!sec) { els.main.replaceChildren(); return; }
  const title = plainField("input", { class: "stitle", id: "stitle-" + sec.id, value: sec.title, "aria-label": "Section title", snapKey: "st" + sec.id,
    oninput: e => { sec.title = e.target.value; changed(); paintRail(); paintDial(); } });
  const purpose = richField({ id: "purpose-" + sec.id, cls: "purpose", html: richOf(sec, "purposeHtml", "purpose"), label: "Point of this section",
    placeholder: "Point of this section: what the reader should believe after it", snapKey: "sp" + sec.id,
    onchange: (html, txt) => { sec.purposeHtml = html; sec.purpose = txt; changed(); } });

  // A comment on the structure: should this be a section of its own, merged, moved? Same bubble as a claim's comment.
  const structure = commentBox(sec, { id: "scm-" + sec.id, label: "Comment on the structure",
    placeholder: sec.doubt ? "Why unsure?" : "Comment on the structure",
    title: "Comment on the structure: should this be a section of its own, merged, moved? (@ mentions a section or a paper)",
    after: () => { paintRail(); paintQueue(); }, sections: "first", sec });

  const kindSel = h("select", { id: "kind-" + sec.id, "aria-label": "Section kind", onchange: e => act(() => { sec.kind = e.target.value; }) },
    ...Object.entries(KINDS).map(([k, v]) => h("option", { value: k, selected: k === sec.kind }, v)));
  const move = d => act(() => {
    const same = S.sections.filter(x => x.kind === sec.kind), i = same.indexOf(sec), other = same[i + d];
    if (!other) return; const a = S.sections.indexOf(sec), b = S.sections.indexOf(other);
    [S.sections[a], S.sections[b]] = [S.sections[b], S.sections[a]];
  });


  const target = store.linkFor && sec.claims.find(c => c.id === store.linkFor);
  if (store.linkFor && !target) store.linkFor = null;
  const rows = [];
  sec.claims.forEach((c, i) => { const r = rows.at(-1); (r && r.row === c.row ? r.items : (rows.push({ row: c.row, items: [] }), rows.at(-1).items)).push(c.link ? linkCard(sec, c) : c.fig === "table" ? tableCard(sec, c, numButton, deleteCard, figMeta(c, "table")) : c.fig ? mediaCard(sec, c, numButton, deleteCard, () => paintMain()) : claimCard(sec, c, claimNo(sec, c) - 1)); });
  const claims = h("div", { class: "claims" + (store.linkFor ? " linking" : ""), id: "claims" }, ...rows.map(r => h("div", { class: "row" }, ...r.items)));
  const linkbar = target && h("div", { class: "linkbar", role: "status" },
    `${target.link ? labelOf(S, secById(S, target.link) || sec) : target.fig ? figLabel(S, target) : claimNo(sec, target)} follows from… click the number it rests on`,
    h("button", { onclick: () => { store.linkFor = null; paintMain(); } }, "Done"));
  const hint = sec.claims.length > 1 && !store.linkFor && h("div", { class: "hint" }, "Click a number to draw arrows into it from the claims it rests on. Drag a number to move the card: beside another card, or onto its own line. Drop photos anywhere, or onto a claim.");
  els.main.replaceChildren(h("section", { class: "sheet" + (sec.doubt ? " doubt" : ""), "aria-label": sec.title || "Section" },
    h("div", { class: "shead" },
      h("div", { class: "slab", "aria-hidden": "true" }, sec.kind === "main" ? "§" + labelOf(S, sec) : labelOf(S, sec)),
      title,
      h("div", { class: "smeta" }, kindSel,
        h("button", { class: "ibtn", onclick: () => move(-1), "aria-label": "Move section up" }, "↑"),
        h("button", { class: "ibtn", onclick: () => move(1), "aria-label": "Move section down" }, "↓"),
        h("button", { class: "ibtn", title: "Add a subsection", onclick: () => addSubsection(parentOf(S, sec) || sec) }, "+ Subsection"),
        h("button", { class: "ibtn doubt" + (sec.doubt ? " on" : ""), "aria-pressed": String(!!sec.doubt),
          title: sec.doubt ? "You marked this section as unsure; click when it is settled" : "Mark the whole section as unsure, with a comment saying why",
          onclick: () => toggleDoubt(sec) }, sec.doubt ? "Unsure ✓" : "? Unsure"),
        h("button", { class: "ibtn danger", onclick: () => deleteSection(sec) }, "Delete"))),
    h("div", { class: "purposebox" }, h("label", { onclick: () => purpose.focus() }, "Point"), purpose, structure.add, structure.box),
    linkbar, claims, hint,
    h("div", { class: "addrow" },
      h("button", { class: "add", id: "add-claim", onclick: () => {
        const id = uid("c");
        act(() => sec.claims.push({ id, status: "backed", text: "", evidence: [], note: "", from: [], row: sec.claims.length ? sec.claims.at(-1).row + 1 : 0 }));
        focusField(id);
      } }, "+ Add claim"),
      h("button", { class: "add fig", id: "add-fig", "aria-haspopup": "menu", title: "Add a table, a drawing or a photo",
        onclick: e => figMenu(e.currentTarget, sec) }, "+ Figure"))));
  watchClaims(claims);
  drawingPainted();
  if (focusClaim) focusField(focusClaim);
}

function claimCard(sec, c, i) {
  const S = store.S;
  const text = richField({ id: "ct-" + c.id, cls: "ctext", html: richOf(c, "html", "text"), label: `Claim ${i + 1}`, placeholder: "Claim",
    snapKey: "ct" + c.id, onchange: (html, txt) => {
      const was = c.text || "";
      c.html = html; c.text = txt;
      if (credit(c, was)) { const n = authorsLine(c); authors.replaceWith(n); authors = n; }
      changed(); paintQueue(); drawArrows();
    } });
  let authors = authorsLine(c);
  const num = numButton(sec, c, i + 1, `Claim ${i + 1}, ${SNAME[c.status]}`);
  // Premises in other sections show as "← §2.3" links.
  const external = c.from.map(id => claimRef(S, id)).filter(r => r && r.sec !== sec);
  const open = openDetails.has(c.id);
  const comment = commentBox(c, { id: "cm-" + c.id, label: "Comment on this claim", placeholder: "Comment",
    title: "Comment: what bothers you about this claim (@ mentions a paper or a section)", after: () => { paintQueue(); drawArrows(); }, sec, claim: c });
  const openIt = focusKey => { openDetails.add(c.id); paintMain(); requestAnimationFrame(() => document.getElementById(focusKey + "-" + c.id)?.focus()); };
  return h("article", { class: "claim", "data-cid": c.id,
      onmouseenter: () => drawArrows(c.id), onmouseleave: () => drawArrows() },
    num,
    h("div", { class: "cbody" },
      text,
      photoStrip(sec, c),
      h("div", { class: "meta" },
        h("button", { class: "stat", "data-s": c.status, title: "Change status: backed → shaky → missing → question (an open decision)",
          onclick: () => act(() => { c.status = STATUS[(STATUS.indexOf(c.status) + 1) % STATUS.length]; }) }, h("i", {}), SNAME[c.status]),
        ...c.evidence.map((ev, k) => paperRef(ev.src) || ev.idea ? null : h("span", { class: "chip" },
          h("code", {}, ev.src), ev.note && h("span", {}, ev.note),
          h("button", { "aria-label": "Remove source", onclick: () => act(() => c.evidence.splice(k, 1)) }, "×"))),
        ...external.map(r => h("button", { class: "from", onclick: () => select(r.sec.id, r.c.id), title: r.c.text },
          r.c.fig ? `← ${figLabel(S, r.c)}` : r.c.link ? `← ${r.sec.kind === "main" ? "§" : ""}${labelOf(S, secById(S, r.c.link) || r.sec)}` : `← ${r.sec.kind === "main" ? "§" : ""}${labelOf(S, r.sec)}.${r.n}`)),
        !open && c.where && h("button", { class: "where", title: "Where the paper supports this (click to edit)", onclick: () => openIt("where") }, c.where),
        !open && h("button", { class: "from more", title: "Where the paper supports this, what would fix it",
          onclick: () => openIt("where") }, c.where || c.fix ? "details" : "＋ details"),
        comment.add,
        sourceInput(c, cid => focusField(cid, "ev-"))),
      citeBlock(c),
      comment.box,
      !open && c.fix && h("button", { class: "fixline", title: "What would fix this gap (click to edit)", onclick: () => openIt("fix") }, h("b", {}, "Would fix it: "), c.fix),
      open && details(c),
      authors),
    h("button", { class: "tbtn x", "aria-label": "Delete claim", title: "Delete claim",
      onclick: () => deleteCard(c, "Claim deleted") }, "×"));
}
// A table's own status and its comment. The status is optional (`mark`): none → backed → shaky → missing → question
// → none. It colours the card like a claim's, but a table is still not counted with the claims.
function figMeta(c, what) {
  const sec = store.S.sections.find(x => x.claims.includes(c));
  const comment = commentBox(c, { id: "cm-" + c.id, label: `Comment on this ${what}`, placeholder: "Comment",
    title: `Comment on this ${what} (@ mentions a paper or a section)`, after: () => drawArrows(), sec, claim: c });
  const marks = [undefined, ...STATUS], next = marks[(marks.indexOf(c.mark) + 1) % marks.length];
  const stat = h("button", { class: "stat" + (c.mark ? "" : " none"), "data-s": c.mark || null,
    title: `Mark this ${what}: ${c.mark ? SNAME[c.mark] : "no status"} → ${next ? SNAME[next] : "no status"}`,
    onclick: () => act(() => { if (next) c.mark = next; else delete c.mark; }) }, h("i", {}), c.mark ? SNAME[c.mark] : "status");
  return { meta: h("div", { class: "meta fmeta" }, stat, comment.add), box: comment.box };
}
// Delete a claim or a figure card, with the arrows to and from it. Undo brings it back.
function deleteCard(c, msg) {
  const S = store.S, sec = S.sections.find(x => x.claims.includes(c)); if (!sec) return;
  act(() => { sec.claims.splice(sec.claims.indexOf(c), 1); for (const x of allClaims(S)) if (x.from) x.from = x.from.filter(id => id !== c.id); });
  toast(msg, "Undo", () => undo());
}
// "+ Figure": a small menu of the kinds of figure a section can hold.
function figMenu(btn, sec) {
  document.querySelector(".figmenu")?.remove();
  const close = () => { menu.remove(); removeEventListener("pointerdown", away, true); removeEventListener("keydown", key, true); };
  const away = e => { if (!menu.contains(e.target) && e.target !== btn) close(); };
  const key = e => { if (e.key === "Escape") { e.preventDefault(); close(); btn.focus(); } };
  const item = (label, hint, run) => h("button", { class: "figitem", role: "menuitem", onclick: () => { close(); run(); } },
    h("span", {}, label), h("span", { class: "fighint" }, hint));
  const menu = h("div", { class: "figmenu", role: "menu", "aria-label": "Add a figure" },
    item("Table", "or paste cells from a spreadsheet", () => addTable(sec)),
    item("Drawing", "or drop an .excalidraw file on the page", () => newDrawing(sec, () => paintMain())),
    item("Photo", "or drop or paste one anywhere", () => pickPhotos(sec)));
  document.body.append(menu);
  const r = btn.getBoundingClientRect();
  menu.style.left = Math.min(r.left, innerWidth - menu.offsetWidth - 8) + "px";
  menu.style.top = (r.bottom + 6 + menu.offsetHeight < innerHeight ? r.bottom + 6 : r.top - menu.offsetHeight - 6) + "px";
  setTimeout(() => { addEventListener("pointerdown", away, true); addEventListener("keydown", key, true); });
  menu.querySelector("button").focus();
}

// A card's number circle. Drag it to move the card; click it to draw arrows into the card, then click the circles of
// the cards it rests on. Claim cards and subsection blocks share it.
function numButton(sec, c, label, aria) {
  const S = store.S, target = store.linkFor && claimRef(S, store.linkFor)?.c;
  const picked = target && target !== c && target.from.includes(c.id);
  const status = c.link ? worstStatus(secById(S, c.link)?.claims || []) : c.fig ? c.mark : c.status;
  return h("button", { class: "num" + (picked ? " picked" : "") + (store.linkFor === c.id ? " target" : ""), "data-s": status || null, "data-n": c.id,
    "aria-label": aria,
    title: store.linkFor ? (store.linkFor === c.id ? "Done drawing arrows" : "Toggle: the card follows from this one") : "Click: draw arrows into this card · Drag: move the card",
    onpointerdown: e => { if (!store.linkFor && e.button === 0) startDrag(e, sec, c, () => paintMain()); },
    onclick: () => {
      if (dragState.justDragged) { dragState.justDragged = false; return; }
      if (!store.linkFor || store.linkFor === c.id) { store.linkFor = store.linkFor ? null : c.id; paintMain(); return; }
      act(() => { const f = target.from, k = f.indexOf(c.id); k >= 0 ? f.splice(k, 1) : f.push(c.id); });
    } }, label);
}

// A subsection's block in its parent section: its number and title, how well its claims are backed, and a button
// that opens it. It moves and takes arrows like a claim card (see numButton); it cannot be deleted on its own.
function linkCard(sec, c) {
  const S = store.S, sub = secById(S, c.link);
  if (!sub) return null;
  const lab = labelOf(S, sub), list = own(sub.claims), cn = counts(list), n = list.length;
  const go = () => select(sub.id);
  return h("article", { class: "claim subblock", "data-cid": c.id,
      onmouseenter: () => drawArrows(c.id), onmouseleave: () => drawArrows() },
    numButton(sec, c, lab, `Subsection ${lab}`),
    h("div", { class: "cbody" },
      h("button", { class: "subname", title: "Open this subsection", onclick: go }, sub.title || "Untitled"),
      h("div", { class: "meta" },
        h("span", { class: "mini" }, ...STATUS.map(k => h("span", { style: `width:${n ? cn[k] / n * 100 : 0}%;background:var(--${k})` }))),
        h("span", { class: "subcount" }, n === 1 ? "1 claim" : `${n} claims`),
        h("button", { class: "ibtn go", title: "Open this subsection", onclick: go }, "Open →"))));
}

const mine = e => !!e.noteBy && isMe(e.noteBy.who);
// Your new name goes on every comment, reply and claim you wrote (on this map), and on what you write from now on.
function renameMe(name) {
  if (name === me().name) return;
  snapshot();
  setMyName(store.S, name);
  for (const inp of els.main.querySelectorAll("input.cby-name")) if (inp !== document.activeElement) { inp.value = name; fitName(inp); }
  changed(); paintQueue(); paintRail();
}
// Your name where it shows on something you wrote: click it to change it. Enter or Escape goes on to `next`.
function nameInput(value, next) {
  const inp = h("input", { class: "cby-name", value, placeholder: "Your name",
    "aria-label": "Your name, shown on what you write", title: "Your name, shown on your claims, comments and replies (click to change)",
    oninput: () => fitName(inp),
    onkeydown: ev => {
      if (ev.key === "Enter") { ev.preventDefault(); next(); }
      if (ev.key === "Escape") { inp.value = me().name; fitName(inp); next(); }
    },
    onchange: () => renameMe(inp.value.trim()) });
  fitName(inp);
  return inp;
}
// A claim's authors after its text changed from `was` (see authorsLine). Whoever changes the text becomes an author;
// whoever puts it back as it was before they started (in this visit) is not one after all, and a text emptied has no
// authors left: whoever writes the new text is its author. Returns true if the list changed.
const textBefore = new Map();   // claim id + your id -> its text before you first changed it in this visit (not saved)
function credit(c, was) {
  const m = me(), by = c.by || [], mineAt = by.findIndex(a => a.who === m.who), key = c.id + " " + m.who;
  if (mineAt < 0 && !textBefore.has(key)) textBefore.set(key, was);
  let next;
  if (!(c.text || "").trim()) next = [];
  else if (textBefore.has(key) && c.text === textBefore.get(key)) next = by.filter(a => a.who !== m.who);
  else next = mineAt < 0 ? [...by, { name: m.name, who: m.who }] : by;
  if (next === by || same(next, by)) return false;
  if (next.length) c.by = next; else delete c.by;
  return true;
}
// Who wrote a claim: everyone who wrote or edited its text, first writer first (`by`: [{ name, who }]).
function authorsLine(c) {
  const by = c.by || [];
  if (!by.length) return h("div", { class: "cauthors", hidden: true });
  const line = h("div", { class: "cauthors", title: "Wrote or edited this claim" });
  by.forEach((a, k) => line.append(...(k ? [h("span", { class: "csep" }, "·")] : []),
    isMe(a.who) ? nameInput(a.name, () => line.querySelector("input")?.blur()) : h("span", { class: "cby-name" }, a.name || "Someone")));
  return line;
}
const fitName = inp => { inp.size = Math.max(4, (inp.value || inp.placeholder).length + 1); };
// "3 Dec", or "3 Dec 2025" for another year; the full date and time on hover.
function when(t) {
  const d = new Date(t);
  if (!t || isNaN(d)) return null;
  const year = d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {};
  return h("time", { class: "cby-time", datetime: t, title: d.toLocaleString() }, d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...year }));
}

// A comment, on a claim (what bothers you about it) or on a section (a question about the structure), with its replies.
// The comment is stored as the claim's or section's `note`; replies in its `replies`, each { id, note, noteRefs?,
// noteBy }. A non-empty comment always shows as a bubble. "comment" opens an empty one; leaving it empty closes it
// again (shown or hidden only, never a repaint, which would swallow the click that caused it).
// Every comment and reply is signed (`noteBy`: { name, who, time }) when its first letter is typed, with the name you
// gave in this browser. The name shows above the text, with the date; an old comment written before comments were
// signed shows none. Only your own comments and replies can be edited (click your name to change it); anyone's can be
// deleted, and deleting the comment that starts a thread makes the first reply start it.
// "Reply" under a comment adds a reply; one left empty disappears when you leave it.
// The text is edited in place, mentions included: typing "@" picks a paper or a section (see mentionInput) and puts
// in a tag with its name. A paper's name is edited right inside the tag; every name given to a paper becomes a name you
// can call it by in later mentions. Stored as text with "@<name>" plus `noteRefs`, one { src, at, meta?, label?, color? }
// per mention, `at` being the name; a section is { src: "sec:<id>", at }.
// `o` is the claim or section; `after` repaints what lists the comment.
// "Unsure": the whole section is marked as one you are not sure about (`doubt: true`). It is tinted, here and in the list
// on the left, and its comment opens so you can say why; the comment shows under the Point, on hover in the list and in
// the Gaps list. Clicking again marks it settled (the comment stays until you delete it).
function toggleDoubt(sec) {
  const on = !sec.doubt;
  act(() => { if (on) sec.doubt = true; else delete sec.doubt; });
  if (on) requestAnimationFrame(() => {
    const add = els.main.querySelector(".purposebox>.cadd");
    if (add && !add.hidden) add.click(); else document.getElementById("scm-" + sec.id)?.focus();
  });
}
function commentBox(o, { id, label, placeholder, title, after, sections = true, sec, claim }) {
  const has = e => !!(e.note || "").trim();
  const isRes = () => !!o.resolved && has(o);
  const isExp = () => expandedResolved.has(id);
  const list = h("div", { class: "cthread", hidden: isRes() && !isExp() });
  const box = h("div", { class: "comment" + (isRes() ? " resolved" + (isExp() ? " open" : "") : ""), hidden: !has(o) });
  const add = h("button", { class: "from more cadd", hidden: has(o), title,
    onclick: () => { add.hidden = true; box.hidden = false; drawArrows(); focusEntry(list.firstChild); } }, bubbleIcon(), "comment");
  const reply = h("button", { class: "creply", hidden: !has(o), title: "Reply to this comment",
    onclick: () => { const el = entry({ id: uid("r"), note: "" }, false); list.append(el); reply.hidden = true; drawArrows(); focusEntry(el); } }, "Reply");
  const resolveBtn = h("button", { class: "cresolve", hidden: !has(o) || isRes(), title: "Mark this thread as resolved",
    onclick: () => { act(() => { const m = me(); o.resolved = { name: m.name, who: m.who, time: new Date().toISOString() }; expandedResolved.delete(id); }); recordThreadEvent(sec || o, claim || null, o, "resolved"); } }, "✓ Resolve");
  const actions = h("div", { class: "cactions", hidden: isRes() && !isExp() }, reply, resolveBtn);
  const resBar = isRes() ? h("div", { class: "cresolved-bar" },
    h("span", { class: "cresolved-txt" }, "✓ Resolved", o.resolved.name ? ` by ${o.resolved.name}` : "", o.resolved.time ? " · " : "", when(o.resolved.time)),
    h("span", { class: "cresolved-btns" },
      h("button", { class: "cshow", title: isExp() ? "Collapse resolved thread" : "Show resolved thread",
        onclick: () => {
          if (expandedResolved.has(id)) expandedResolved.delete(id); else expandedResolved.add(id);
          const open = isExp();
          box.classList.toggle("open", open);
          list.hidden = !open; actions.hidden = !open;
          drawArrows();
          const b = box.querySelector(".cshow"); if (b) b.textContent = open ? "Hide" : `Show (${1 + (o.replies || []).length})`;
        } }, isExp() ? "Hide" : `Show (${1 + (o.replies || []).length})`),
      h("button", { class: "creopen", title: "Reopen this thread",
        onclick: () => act(() => { delete o.resolved; expandedResolved.delete(id); }) }, "Reopen"))) : null;
  if (resBar) box.append(resBar);
  box.append(list, actions);
  // A new comment asks for your name first if this browser has none yet.
  const focusEntry = el => { const n = el.querySelector("input.cby-name"); (n && !n.value ? n : el._field).focus(); };
  const removeReply = e => { const k = (o.replies || []).indexOf(e); if (k >= 0) o.replies.splice(k, 1); if (o.replies && !o.replies.length) delete o.replies; };
  const promote = () => {   // the first reply starts the thread
    const r = o.replies.shift();
    o.note = r.note;
    if (r.noteRefs) o.noteRefs = r.noteRefs; else delete o.noteRefs;
    if (r.noteBy) o.noteBy = r.noteBy; else delete o.noteBy;
    if (!o.replies.length) delete o.replies;
  };
  const clearHead = () => { o.note = ""; delete o.noteRefs; delete o.noteBy; delete o.resolved; expandedResolved.delete(id); };
  const sign = e => { const m = me(); e.noteBy = { name: m.name, who: m.who, time: new Date().toISOString() }; };

  function byline(e, field) {
    if (e.noteBy && !mine(e)) return h("div", { class: "cby" }, h("span", { class: "cby-name" }, byName(e)), when(e.noteBy.time));
    if (!e.noteBy && has(e)) return null;   // written before comments were signed
    const inp = nameInput(e.noteBy ? e.noteBy.name : me().name, () => field.focus());
    return h("div", { class: "cby" }, inp, e.noteBy && when(e.noteBy.time));
  }

  function entry(e, head) {
    const fid = head ? id : id + "-" + e.id, ro = !!e.noteBy && !mine(e);
    const field = h("div", { id: fid, class: "cfield", contenteditable: ro ? "false" : "true", role: "textbox", "aria-multiline": "true",
      "aria-readonly": ro ? "true" : null, "aria-label": head ? label : "Reply", "data-ph": head ? placeholder : "Reply",
      onfocus: () => endTyping(),
      oninput: () => {
        snapshot(fid);
        const was = has(e), r = readComment(field);
        e.note = r.note; if (r.refs.length) e.noteRefs = r.refs; else delete e.noteRefs;
        if (!was && has(e) && !e.noteBy) { sign(e); const b = byline(e, field); if (b) by.replaceWith(b); by = b || by; }
        if (!head && has(e) && !(o.replies || []).includes(e)) (o.replies ||= []).push(e);
        reply.hidden = !has(o) || [...list.children].some(x => !has(x._e));
        resolveBtn.hidden = !has(o) || isRes();
        changed(); after();
        if (has(e)) recordThreadEvent(sec || o, claim || null, o, head ? "comment" : "reply");
      },
      onkeydown: ev => {
        if (ev.defaultPrevented) return;
        if (ev.key === "Enter" && !ev.isComposing) { ev.preventDefault(); document.execCommand("insertLineBreak"); }
        if (ev.key === "Escape") field.blur();
      },
      onpaste: ev => { ev.preventDefault(); document.execCommand("insertText", false, ev.clipboardData.getData("text/plain")); } });
    field.append(...commentNodes(e));
    if (!ro) mentionInput(field, mentionEl, { sections });
    mathField(field);
    let by = byline(e, field) || h("div", { class: "cby", hidden: true });
    const el = h("div", { class: "centry" + (head ? "" : " reply") },
      h("span", { class: "cicon" }, head ? bubbleIcon() : null), h("div", { class: "cmain" }, by, field),
      h("button", { class: "cdel", "aria-label": head ? "Delete comment" : "Delete reply", title: head ? "Delete comment" : "Delete reply",
        onclick: () => act(() => { if (!head) removeReply(e); else if (o.replies?.length) promote(); else clearHead(); }) }, "×"));
    el._e = e; el._field = field;
    // Leaving an empty comment or reply (its name field counts as inside it) closes it.
    el.addEventListener("focusout", ev => {
      if (el.contains(ev.relatedTarget)) return;
      if (ev.target === field) hideRef(true);
      if (has(e)) return;
      if (!head) { removeReply(e); el.remove(); reply.hidden = !has(o); changed(); after(); drawArrows(); return; }
      if (o.replies?.length) { act(promote); return; }
      clearHead(); field.replaceChildren(); box.hidden = true; add.hidden = false; drawArrows();
    });
    return el;
  }

  list.append(entry(o, true), ...(has(o) ? o.replies || [] : []).map(r => entry(r, false)));
  return { box, add };
}
// A mention tag: the paper's name, in its group colour if it has one. Hover: the paper's full name.
// A section's tag shows the section's current number and title, cannot be renamed, and opens the section on a click.
function mentionEl(r) {
  const sid = /^sec:(.+)$/.exec(r.src)?.[1];
  if (sid) {
    const sec = secById(store.S, sid);
    const el = h("span", { class: "mention secref" + (sec ? "" : " gone"), "data-src": r.src, contenteditable: "false",
      title: sec ? "Open " + secName(store.S, sec) : "This section was deleted",
      onclick: e => { if (!secById(store.S, sid)) return; e.preventDefault(); store.gapScope = "sec"; select(sid); } }, sec ? secName(store.S, sec) : r.at);
    el._ref = r;
    return el;
  }
  const el = h("span", { class: "mention", "data-src": r.src, "data-g": r.color || null, style: r.color ? `--g:var(--g-${r.color})` : null }, r.at);
  el._ref = r;
  const p = paperRef(r.src);
  if (p) {
    el.addEventListener("mouseenter", () => { const m = el._ref.meta; showTip(el, m && m.title ? m.title + (m.year ? ` (${m.year})` : "") : p.label); });
    el.addEventListener("mouseleave", hideTip);
  }
  return el;
}
// Stored comment -> nodes for the editor: text, line breaks and mention tags.
function commentNodes(c) {
  const text = c.note || "", refs = (c.noteRefs || []).filter(r => r.at).sort((a, b) => b.at.length - a.at.length);
  const out = [], lines = t => t.split("\n").flatMap((x, i) => i ? [h("br"), x] : [x]).filter(x => x !== "");
  if (!refs.length) return lines(text);
  const re = new RegExp("@(" + refs.map(r => r.at.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "g");
  let last = 0, m;
  while ((m = re.exec(text))) {
    out.push(...lines(text.slice(last, m.index)), mentionEl(refs.find(x => x.at === m[1])));
    last = m.index + m[0].length;
  }
  out.push(...lines(text.slice(last)));
  return out;
}
// Editor -> { note, refs }. A tag whose name was emptied is dropped.
function readComment(field) {
  let note = ""; const refs = [];
  const walk = n => {
    for (const k of n.childNodes) {
      if (k.nodeType === 3) { note += k.data.replace(/ /g, " "); continue; }
      if (k.nodeType !== 1) continue;
      if (k.classList.contains("mention") && k._ref) {
        const at = k.textContent.replace(/[\s ]+/g, " ").replace(/@/g, "").trim();
        if (at) { note += "@" + at; const r = { ...k._ref, at }; delete r.note; refs.push(r); }
        continue;
      }
      if (k.tagName === "BR") { note += "\n"; continue; }
      if (k.classList.contains("mx")) { note += k.dataset.src; continue; }   // a drawn formula: its "$…$" source
      if ((k.tagName === "DIV" || k.tagName === "P") && note && !note.endsWith("\n")) note += "\n";
      walk(k);
    }
  };
  walk(field);
  return { note: note.replace(/\s+$/, ""), refs };
}

// Optional fields of a claim (schema v1): where the paper supports it, what evidence would fix a gap.
function details(c) {
  const row = (key, label, tag, placeholder) => h("label", { class: "drow" }, h("span", {}, label),
    plainField(tag, { id: key + "-" + c.id, class: "dfield", value: c[key] || "", placeholder, rows: tag === "textarea" ? 1 : null, snapKey: key + c.id,
      oninput: e => { if (e.target.value) c[key] = e.target.value; else delete c[key]; changed(); if (key === "fix") paintQueue(); } }));
  const showFix = c.fix || c.status !== "backed" || store.S.mode === "review";
  return h("div", { class: "details" },
    row("where", "Where in the paper", "input", "p. 4, §3.2, Fig. 2"),
    showFix && row("fix", "Would fix it", "textarea", "What evidence would close this gap"),
    h("button", { class: "from", onclick: () => { openDetails.delete(c.id); paintMain(); } }, "Done"));
}
