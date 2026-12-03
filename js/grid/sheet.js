// The open section: its title, point, and the grid of claim cards with their arrows.

import { h, toast, bubbleIcon } from "../ui/dom.js";
import { store, act, changed, undo } from "../state/store.js";
import { STATUS, SNAME, KINDS, uid, secById, allClaims, claimRef, labelOf } from "../state/model.js";
import { richField, richOf, plainField, autosize } from "../ui/richtext.js";
import { paperRef } from "../refs/parse.js";
import { citeChip, showRef, hideRef } from "../refs/chips.js";
import { sourceInput, mentionInput } from "../refs/suggest.js";
import { startDrag, dragState } from "./drag.js";
import { drawArrows, watchClaims } from "./arrows.js";
import { els, select, focusField, paintRail, paintDial, paintQueue } from "../ui/render.js";

// Claims whose detail fields (where / what would fix it) are open for editing. View state, not saved.
// Closed, `where` shows as a tag in the card's meta row and `fix` as a line under the card.
// The claim's `note` is its comment: a bubble under the card, shown whenever it is not empty (see commentBox).
const openDetails = new Set();

export function paintMain(focusClaim) {
  const S = store.S, sec = secById(S, store.sel);
  if (!sec) { els.main.replaceChildren(); return; }
  const title = plainField("input", { class: "stitle", id: "stitle-" + sec.id, value: sec.title, "aria-label": "Section title", snapKey: "st" + sec.id,
    oninput: e => { sec.title = e.target.value; changed(); paintRail(); paintDial(); } });
  const purpose = richField({ id: "purpose-" + sec.id, cls: "purpose", html: richOf(sec, "purposeHtml", "purpose"), label: "Point of this section",
    placeholder: "Point of this section: what the reader should believe after it", snapKey: "sp" + sec.id,
    onchange: (html, txt) => { sec.purposeHtml = html; sec.purpose = txt; changed(); } });

  const kindSel = h("select", { id: "kind-" + sec.id, "aria-label": "Section kind", onchange: e => act(() => { sec.kind = e.target.value; }) },
    ...Object.entries(KINDS).map(([k, v]) => h("option", { value: k, selected: k === sec.kind }, v)));
  const move = d => act(() => {
    const same = S.sections.filter(x => x.kind === sec.kind), i = same.indexOf(sec), other = same[i + d];
    if (!other) return; const a = S.sections.indexOf(sec), b = S.sections.indexOf(other);
    [S.sections[a], S.sections[b]] = [S.sections[b], S.sections[a]];
  });

  const idx = S.sections.indexOf(sec);
  const confirm = store.pendingDelete === sec.id && h("div", { class: "confirm", role: "alert" },
    `Delete ${labelOf(S, sec)} “${sec.title}” and its ${sec.claims.length} claims? Undo can bring it back.`,
    h("button", { class: "ibtn danger", onclick: () => {
      store.pendingDelete = null;
      if (S.sections.length === 1) { toast("A map keeps at least one section"); paintMain(); return; }
      act(() => {
        const gone = new Set(sec.claims.map(c => c.id));
        S.sections.splice(idx, 1);
        for (const x of allClaims(S)) x.from = (x.from || []).filter(id => !gone.has(id));
        store.sel = (S.sections[Math.max(0, idx - 1)] || S.sections[0])?.id;
      });
    } }, "Delete"),
    h("button", { class: "ibtn", onclick: () => { store.pendingDelete = null; paintMain(); } }, "Keep"));

  const target = store.linkFor && sec.claims.find(c => c.id === store.linkFor);
  if (store.linkFor && !target) store.linkFor = null;
  const rows = [];
  sec.claims.forEach((c, i) => { const r = rows.at(-1); (r && r.row === c.row ? r.items : (rows.push({ row: c.row, items: [] }), rows.at(-1).items)).push(claimCard(sec, c, i)); });
  const claims = h("div", { class: "claims" + (store.linkFor ? " linking" : ""), id: "claims" }, ...rows.map(r => h("div", { class: "row" }, ...r.items)));
  const linkbar = target && h("div", { class: "linkbar", role: "status" },
    `${sec.claims.indexOf(target) + 1} follows from… click the number it rests on`,
    h("button", { onclick: () => { store.linkFor = null; paintMain(); } }, "Done"));
  const hint = sec.claims.length > 1 && !store.linkFor && h("div", { class: "hint" }, "Click a number to draw arrows into it from the claims it rests on. Drag a number to move the card: beside another card, or onto its own line.");
  els.main.replaceChildren(h("section", { class: "sheet", "aria-label": sec.title || "Section" },
    h("div", { class: "shead" },
      h("div", { class: "slab", "aria-hidden": "true" }, sec.kind === "main" ? "§" + labelOf(S, sec) : labelOf(S, sec)),
      title,
      h("div", { class: "smeta" }, kindSel,
        h("button", { class: "ibtn", onclick: () => move(-1), "aria-label": "Move section up" }, "↑"),
        h("button", { class: "ibtn", onclick: () => move(1), "aria-label": "Move section down" }, "↓"),
        h("button", { class: "ibtn danger", onclick: () => { store.pendingDelete = sec.id; paintMain(); } }, "Delete"))),
    h("div", { class: "purposebox" }, h("label", { onclick: () => purpose.focus() }, "Point"), purpose),
    confirm, linkbar, claims, hint,
    h("button", { class: "add", id: "add-claim", onclick: () => {
      const id = uid("c");
      act(() => sec.claims.push({ id, status: "missing", text: "", evidence: [], note: "", from: [], row: sec.claims.length ? sec.claims.at(-1).row + 1 : 0 }));
      focusField(id);
    } }, "+ Add claim")));
  watchClaims(claims);
  if (focusClaim) focusField(focusClaim);
}

function claimCard(sec, c, i) {
  const S = store.S;
  const text = richField({ id: "ct-" + c.id, cls: "ctext", html: richOf(c, "html", "text"), label: `Claim ${i + 1}`, placeholder: "Claim",
    snapKey: "ct" + c.id, onchange: (html, txt) => { c.html = html; c.text = txt; changed(); paintQueue(); drawArrows(); } });
  const target = store.linkFor && claimRef(S, store.linkFor)?.c;
  const picked = target && target !== c && target.from.includes(c.id);
  const num = h("button", { class: "num" + (picked ? " picked" : "") + (store.linkFor === c.id ? " target" : ""), "data-s": c.status, "data-n": c.id,
    "aria-label": `Claim ${i + 1}, ${SNAME[c.status]}`,
    title: store.linkFor ? (store.linkFor === c.id ? "Done drawing arrows" : "Toggle: the claim follows from this one") : "Click: draw arrows into this claim · Drag: move the card",
    onpointerdown: e => { if (!store.linkFor && e.button === 0) startDrag(e, sec, c, () => paintMain()); },
    onclick: () => {
      if (dragState.justDragged) { dragState.justDragged = false; return; }
      if (!store.linkFor || store.linkFor === c.id) { store.linkFor = store.linkFor ? null : c.id; paintMain(); return; }
      act(() => { const f = target.from, k = f.indexOf(c.id); k >= 0 ? f.splice(k, 1) : f.push(c.id); });
    } }, i + 1);
  // Premises in other sections show as "← §2.3" links.
  const external = c.from.map(id => claimRef(S, id)).filter(r => r && r.sec !== sec);
  const open = openDetails.has(c.id);
  const comment = commentBox(c);
  const openIt = focusKey => { openDetails.add(c.id); paintMain(); requestAnimationFrame(() => document.getElementById(focusKey + "-" + c.id)?.focus()); };
  return h("article", { class: "claim", "data-cid": c.id,
      onmouseenter: () => drawArrows(c.id), onmouseleave: () => drawArrows() },
    num,
    h("div", { class: "cbody" },
      text,
      h("div", { class: "meta" },
        h("button", { class: "stat", "data-s": c.status, title: "Change status: backed → shaky → missing → question (an open decision)",
          onclick: () => act(() => { c.status = STATUS[(STATUS.indexOf(c.status) + 1) % STATUS.length]; }) }, h("i", {}), SNAME[c.status]),
        ...c.evidence.map((ev, k) => paperRef(ev.src) ? null : h("span", { class: "chip" },
          h("code", {}, ev.src), ev.note && h("span", {}, ev.note),
          h("button", { "aria-label": "Remove source", onclick: () => act(() => c.evidence.splice(k, 1)) }, "×"))),
        ...external.map(r => h("button", { class: "from", onclick: () => select(r.sec.id, r.c.id), title: r.c.text },
          `← ${r.sec.kind === "main" ? "§" : ""}${labelOf(S, r.sec)}.${r.n}`)),
        !open && c.where && h("button", { class: "where", title: "Where the paper supports this (click to edit)", onclick: () => openIt("where") }, c.where),
        !open && h("button", { class: "from more", title: "Where the paper supports this, what would fix it",
          onclick: () => openIt("where") }, c.where || c.fix ? "details" : "＋ details"),
        comment.add,
        sourceInput(c, cid => focusField(cid, "ev-"))),
      c.evidence.some(ev => paperRef(ev.src)) && h("div", { class: "cites" },
        ...c.evidence.map((ev, k) => paperRef(ev.src) ? citeChip(c, ev, k) : null)),
      comment.box,
      !open && c.fix && h("button", { class: "fixline", title: "What would fix this gap (click to edit)", onclick: () => openIt("fix") }, h("b", {}, "Would fix it: "), c.fix),
      open && details(c)),
    h("button", { class: "tbtn x", "aria-label": "Delete claim", title: "Delete claim",
      onclick: () => {
        act(() => { sec.claims.splice(sec.claims.indexOf(c), 1); for (const x of allClaims(S)) if (x.from) x.from = x.from.filter(id => id !== c.id); });
        toast("Claim deleted", "Undo", () => undo());
      } }, "×"));
}

// A comment on a claim, of any status: what bothers you about it (stored as the claim's `note`).
// A non-empty comment always shows as a bubble under the card. "comment" in the meta row opens an empty one;
// leaving it empty closes it again. Both are built every time and only shown or hidden, so opening and closing
// never repaints the section (a repaint on blur would swallow the click that caused it).
// Typing "@" mentions a paper (see mentionInput): the text keeps "@Vaswani et al. 2017" and the paper is kept in
// `noteRefs` as { src, at, meta?, label? }, `at` being the text after the "@". Out of the field, mentions show as links
// that open the reference card on hover; a mention whose text was edited away is dropped.
function commentBox(c) {
  const has = () => !!(c.note || "").trim();
  const field = plainField("textarea", { id: "cm-" + c.id, class: "cfield", value: c.note || "", rows: 1, snapKey: "cm" + c.id, hidden: true,
    placeholder: "What bothers you about this claim? @ mentions a paper", "aria-label": "Comment on this claim",
    oninput: e => {
      c.note = e.target.value || "";
      if (c.noteRefs) { c.noteRefs = c.noteRefs.filter(r => c.note.includes("@" + r.at)); if (!c.noteRefs.length) delete c.noteRefs; }
      changed(); paintQueue(); drawArrows();
    } });
  mentionInput(field, ref => {
    const list = (c.noteRefs || []).filter(r => r.src !== ref.src || r.at !== ref.at);
    c.noteRefs = [...list, ref];
  }, () => (c.noteRefs || []).map(r => r.at));
  field.addEventListener("keydown", e => { if (e.key === "Escape" && !e.defaultPrevented) field.blur(); });
  const view = h("div", { class: "cview", title: "Click to edit",
    onclick: e => { if (e.target.closest(".mention, .mention-in")) return; edit(); } });
  const paintView = () => view.replaceChildren(...commentNodes(c));
  const edit = () => { view.hidden = true; field.hidden = false; drawArrows(); field.focus(); autosize(field); };
  const box = h("div", { class: "comment", hidden: !has() },
    h("span", { class: "cicon" }, bubbleIcon()), h("div", { class: "cmain" }, view, field),
    h("button", { class: "cdel", "aria-label": "Delete comment", title: "Delete comment", onclick: () => act(() => { c.note = ""; delete c.noteRefs; }) }, "×"));
  paintView();
  const add = h("button", { class: "from more cadd", hidden: has(), title: "Comment: what bothers you about this claim (@ mentions a paper)",
    onclick: () => { add.hidden = true; box.hidden = false; edit(); } }, bubbleIcon(), "comment");
  field.addEventListener("blur", () => {
    field.hidden = true; view.hidden = false;
    if (has()) paintView();
    else { c.note = ""; delete c.noteRefs; box.hidden = true; add.hidden = false; }
    drawArrows();
  });
  return { box, add };
}
// The comment's text with each "@mention" shown as the paper's name. Hover: the reference card (with links to the
// paper). Click: rename the mention in place; Enter or leaving the field saves, Escape cancels, empty restores the title.
function commentNodes(c) {
  const text = c.note || "", refs = (c.noteRefs || []).filter(r => r.at).sort((a, b) => b.at.length - a.at.length);
  if (!refs.length) return [text];
  const re = new RegExp("@(" + refs.map(r => r.at.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "g");
  const out = []; let last = 0, m;
  while ((m = re.exec(text))) {
    out.push(text.slice(last, m.index));
    const r = refs.find(x => x.at === m[1]), p = paperRef(r.src);
    const el = h("span", { class: "mention", role: "button", tabindex: 0, title: "Click to rename",
      onclick: () => renameMention(c, r, el), onkeydown: e => { if (e.key === "Enter") { e.preventDefault(); renameMention(c, r, el); } } }, m[1]);
    if (p) { el.addEventListener("mouseenter", () => showRef(el, r, p)); el.addEventListener("mouseleave", () => hideRef()); }
    out.push(el); last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}
function renameMention(c, r, el) {
  hideRef(true);
  const title = (r.meta && r.meta.title) || "";
  const inp = h("input", { class: "mention-in", value: r.at, placeholder: title || "Name", "aria-label": "Name shown for this paper" });
  inp.style.width = Math.max(8, Math.min(60, r.at.length + 2)) + "ch";
  let done = false;
  const finish = save => {
    if (done) return; done = true;
    const v = inp.value.replace(/[@\n]/g, " ").trim() || title || r.at;
    if (!save || v === r.at) { inp.replaceWith(el); return; }
    act(() => {
      const ref = (c.noteRefs || []).find(x => x.src === r.src && x.at === r.at); if (!ref) return;
      c.note = c.note.split("@" + r.at).join("@" + v); ref.at = v;
    });
  };
  inp.addEventListener("input", () => { inp.style.width = Math.max(8, Math.min(60, inp.value.length + 2)) + "ch"; });
  inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); finish(true); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); } });
  inp.addEventListener("blur", () => finish(true));
  el.replaceWith(inp); inp.focus(); inp.select();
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
