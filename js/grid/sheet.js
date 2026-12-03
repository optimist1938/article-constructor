// The open section: its title, point, and the grid of claim cards with their arrows.

import { h, toast, bubbleIcon } from "../ui/dom.js";
import { store, act, changed, undo, snapshot, endTyping } from "../state/store.js";
import { STATUS, SNAME, KINDS, uid, secById, allClaims, claimRef, labelOf } from "../state/model.js";
import { richField, richOf, plainField } from "../ui/richtext.js";
import { paperRef } from "../refs/parse.js";
import { citeBlock, showTip, hideTip, hideRef } from "../refs/chips.js";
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
        ...c.evidence.map((ev, k) => paperRef(ev.src) || ev.idea ? null : h("span", { class: "chip" },
          h("code", {}, ev.src), ev.note && h("span", {}, ev.note),
          h("button", { "aria-label": "Remove source", onclick: () => act(() => c.evidence.splice(k, 1)) }, "×"))),
        ...external.map(r => h("button", { class: "from", onclick: () => select(r.sec.id, r.c.id), title: r.c.text },
          `← ${r.sec.kind === "main" ? "§" : ""}${labelOf(S, r.sec)}.${r.n}`)),
        !open && c.where && h("button", { class: "where", title: "Where the paper supports this (click to edit)", onclick: () => openIt("where") }, c.where),
        !open && h("button", { class: "from more", title: "Where the paper supports this, what would fix it",
          onclick: () => openIt("where") }, c.where || c.fix ? "details" : "＋ details"),
        comment.add,
        sourceInput(c, cid => focusField(cid, "ev-"))),
      citeBlock(c),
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
// leaving it empty closes it again (shown or hidden only, never a repaint, which would swallow the click that caused it).
// The comment is edited in place, mentions included: typing "@" picks a paper (see mentionInput) and puts in a tag
// with its name. The name is edited right inside the tag; every name given to a paper becomes a name you can call
// it by in later mentions. Stored as text with "@<name>" plus `noteRefs`, one { src, at, meta?, label?, color? } per
// mention, `at` being the name.
function commentBox(c) {
  const has = () => !!(c.note || "").trim();
  const field = h("div", { id: "cm-" + c.id, class: "cfield", contenteditable: "true", role: "textbox", "aria-multiline": "true",
    "aria-label": "Comment on this claim", "data-ph": "What bothers you about this claim? @ mentions a paper",
    onfocus: () => endTyping(),
    oninput: () => {
      snapshot("cm" + c.id);
      const r = readComment(field);
      c.note = r.note; if (r.refs.length) c.noteRefs = r.refs; else delete c.noteRefs;
      changed(); paintQueue(); drawArrows();
    },
    onkeydown: e => {
      if (e.defaultPrevented) return;
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); document.execCommand("insertLineBreak"); }
      if (e.key === "Escape") field.blur();
    },
    onpaste: e => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); } });
  field.append(...commentNodes(c));
  mentionInput(field, mentionEl);
  const box = h("div", { class: "comment", hidden: !has() },
    h("span", { class: "cicon" }, bubbleIcon()), field,
    h("button", { class: "cdel", "aria-label": "Delete comment", title: "Delete comment", onclick: () => act(() => { c.note = ""; delete c.noteRefs; }) }, "×"));
  const add = h("button", { class: "from more cadd", hidden: has(), title: "Comment: what bothers you about this claim (@ mentions a paper)",
    onclick: () => { add.hidden = true; box.hidden = false; drawArrows(); field.focus(); } }, bubbleIcon(), "comment");
  field.addEventListener("blur", () => {
    hideRef(true);
    if (has()) return;
    c.note = ""; delete c.noteRefs; field.replaceChildren(); box.hidden = true; add.hidden = false; drawArrows();
  });
  return { box, add };
}
// A mention tag: the paper's name, in its group colour if it has one. Hover: the paper's full name.
function mentionEl(r) {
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
