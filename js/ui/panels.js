// The overview panels: the coloured bar with its legend, the dial, the section list (rail) and the Gaps list (queue).
// All of them count the open section, or the whole paper when "General · all gaps" is chosen (store.gapScope).

import { h, s, bubbleIcon, toast } from "./dom.js";
import { store, act, undo } from "../state/store.js";
import { STATUS, SNAME, KINDS, secById, allClaims, labelOf, counts, uid, parentOf, kidsOf, own, figLabel, thread, byName } from "../state/model.js";
import { els, select, paintScope } from "./render.js";
import { me } from "../storage/me.js";

const scopeClaims = () => own(store.gapScope === "all" ? allClaims(store.S) : (secById(store.S, store.sel) || { claims: [] }).claims);
function scopeName() {
  const x = secById(store.S, store.sel);
  return store.gapScope === "all" || !x ? "whole paper" : (x.kind === "main" ? "§" : "") + labelOf(store.S, x) + " " + (x.title || "Untitled");
}

export function paintSpectrum() {
  const cl = scopeClaims(), c = counts(cl), n = cl.length || 1;
  els.bar.replaceChildren(...STATUS.map(k => h("span", { style: `width:${(c[k] / n) * 100}%;background:var(--${k})` })));
  els.legend.replaceChildren(
    ...STATUS.map(k => h("span", {}, h("i", { class: "sw", style: `background:var(--${k})` }), h("b", {}, c[k]), " " + SNAME[k].toLowerCase())),
    h("span", {}, h("b", {}, cl.length), " claims"), h("span", { class: "lg-scope" }, "in " + scopeName()));
}

// ---------- dial: outer ring = main text, inner ring = appendix; arcs coloured by status ----------
function arc(cx, cy, r0, r1, a0, a1) {
  const p = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = p(r1, a0), [x1, y1] = p(r1, a1), [x2, y2] = p(r0, a1), [x3, y3] = p(r0, a0);
  return `M${x0} ${y0}A${r1} ${r1} 0 ${large} 1 ${x1} ${y1}L${x2} ${y2}A${r0} ${r0} 0 ${large} 0 ${x3} ${y3}Z`;
}
export function paintDial() {
  const S = store.S, C = 170, svg = s("svg", { viewBox: "0 0 340 340", role: "img", "aria-label": "Overview of the paper: sections coloured by status" });
  for (const r of [40, 60, 100, 150, 162]) svg.append(s("circle", { cx: C, cy: C, r, fill: "none", stroke: "var(--rule)", "stroke-width": .6, "stroke-dasharray": r > 150 ? "1 3" : "" }));
  for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; svg.append(s("line", { x1: C + 30 * Math.cos(a), y1: C + 30 * Math.sin(a), x2: C + 166 * Math.cos(a), y2: C + 166 * Math.sin(a), stroke: "var(--rule)", "stroke-width": .4 })); }
  const rings = [{ kind: "main", r0: 112, r1: 148 }, { kind: "appendix", r0: 66, r1: 98 }];
  for (const R of rings) {
    const secs = S.sections.filter(x => x.kind === R.kind);
    const total = secs.reduce((t, x) => t + Math.max(1, own(x.claims).length), 0) || 1;
    const gap = secs.length > 1 ? 0.035 : 0;
    let a = -Math.PI / 2;
    for (const sec of secs) {
      const span = (Math.max(1, own(sec.claims).length) / total) * Math.PI * 2;
      const a0 = a + gap / 2, a1 = a + span - gap / 2 - (secs.length === 1 ? 1e-4 : 0), on = sec.id === store.sel;
      const g = s("g", { class: "seg", tabindex: 0, role: "button", "aria-label": `${labelOf(S, sec)} ${sec.title}`,
        onclick: () => select(sec.id), onkeydown: e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(sec.id); } } });
      g.append(s("title", {}, `${labelOf(S, sec)}. ${sec.title}`));
      const r0 = R.r0, r1 = R.r1 + (on ? 7 : 0);
      if (!own(sec.claims).length) g.append(s("path", { d: arc(C, C, r0, r1, a0, a1), fill: "var(--wash)", stroke: "var(--rule)" }));
      else {
        const c = counts(sec.claims), n = own(sec.claims).length; let b = a0;
        for (const k of STATUS) { if (!c[k]) continue; const e = b + (a1 - a0) * c[k] / n; g.append(s("path", { d: arc(C, C, r0, r1, b, e), fill: `var(--${k})`, opacity: on ? 1 : .78 })); b = e; }
      }
      if (on) g.append(s("path", { d: arc(C, C, r0 - 3, r1 + 3, a0 - .01, a1 + .01), fill: "none", stroke: "var(--ink)", "stroke-width": 1.6 }));
      if (R.kind === "main" && !parentOf(S, sec)) { const m = (a0 + a1) / 2; g.append(s("text", { x: C + 158 * Math.cos(m), y: C + 158 * Math.sin(m) + 3, "text-anchor": "middle", class: "ringlbl" }, labelOf(S, sec))); }
      svg.append(g); a += span;
    }
  }
  const c = counts(scopeClaims());
  svg.append(s("text", { x: C, y: C + 6, "text-anchor": "middle", class: "ctr-n" }, c.missing));
  svg.append(s("text", { x: C, y: C + 24, "text-anchor": "middle", class: "ctr-s" }, "MISSING"));
  svg.append(s("text", { x: C, y: C - 30, "text-anchor": "middle", class: "ctr-s" }, `${c.shaky} SHAKY`));
  els.dial.replaceChildren(svg);
}

// ---------- rail: the list of sections ----------
// A new section is opened without moving the page, and its name is typed right there in the list.
// `insert(S, sec)` puts it in its place.
function newSection(kind, insert) {
  const id = uid(kind[0]);
  keepPlace();
  act(() => { const m = me(); const sec = { id, kind, title: "New section", purpose: "", claims: [], by: { name: m.name, who: m.who } }; insert(store.S, sec); store.sel = id; store.gapScope = "sec"; });
  requestAnimationFrame(() => { const sec = secById(store.S, id); if (sec) renameInRail(sec); });
}
// "+ add" under a heading: right after the open section (after its subsections, too) when that one is of the same kind;
// otherwise at the end of its kind.
function addSection(kind) {
  newSection(kind, (S, sec) => {
    const cur = secById(S, store.sel);
    const top = cur && cur.kind === kind ? parentOf(S, cur) || cur : null, last = top && (kidsOf(S, top).at(-1) || top);
    if (last) S.sections.splice(S.sections.indexOf(last) + 1, 0, sec); else S.sections.push(sec);
  });
}
// "+" on a row of the list: a section right after that one, at the same level (after its subsections, too).
function addAfter(after) {
  newSection(after.kind, (S, sec) => {
    const a = secById(S, after.id) || after;
    if (parentOf(S, a)) { sec.sub = true; S.sections.splice(S.sections.indexOf(a) + 1, 0, sec); return; }
    const last = kidsOf(S, a).at(-1) || a;
    S.sections.splice(S.sections.indexOf(last) + 1, 0, sec);
  });
}
const mini = list => { const c = counts(list), n = own(list).length || 1; return h("span", { class: "mini" }, ...STATUS.map(k => h("span", { style: `width:${c[k] / n * 100}%;background:var(--${k})` }))); };
// Drag a section in the list to move it. Its number follows its new place; dropped under another heading
// (Main text, Appendix, Parking lot) it becomes that kind of section.
function railDrag(e, sec) {
  if (e.button !== 0 || e.target.closest(".rdel, .radd")) return;
  const item = e.currentTarget, y0 = e.clientY;
  let on = false, bar = null, drop = null;
  const place = (x, y) => {
    const heads = [...els.rail.querySelectorAll(".railgrp")];
    const head = heads.filter(x => x.getBoundingClientRect().top <= y).at(-1) || heads[0];
    const kind = head.dataset.kind;
    const items = [...els.rail.querySelectorAll(".ritem[data-sid]")].filter(x => x !== item && secById(store.S, x.dataset.sid).kind === kind);
    const before = items.find(x => { const r = x.getBoundingClientRect(); return y < r.top + r.height / 2; });
    const ref = before || items.at(-1) || head, r = ref.getBoundingClientRect(), rr = els.rail.getBoundingClientRect();
    // Pulled to the right, under a section: it becomes a subsection.
    const above = before ? items[items.indexOf(before) - 1] : items.at(-1);
    const asSub = !!above && x > rr.left + 70;
    const left = rr.left + (asSub ? 44 : 8);
    bar.style.left = left + "px"; bar.style.width = rr.right - 8 - left + "px";
    bar.style.top = (before ? r.top - 2 : r.bottom + 1) + "px";
    return { kind, before: before && before.dataset.sid, sub: asSub };
  };
  const move = m => {
    if (!on) {
      if (Math.abs(m.clientY - y0) < 5) return;
      on = true; item.classList.add("dragging"); document.body.classList.add("raildragging");
      bar = h("div", { class: "rail-bar" }); document.body.append(bar);
    }
    m.preventDefault();
    drop = place(m.clientX, m.clientY);
  };
  const up = () => {
    removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
    if (!on) return;
    bar.remove(); item.classList.remove("dragging"); document.body.classList.remove("raildragging");
    // Swallow the click that may follow the drag (none comes when it ends over another item, hence the time limit).
    const eat = ev => { ev.stopPropagation(); ev.preventDefault(); };
    addEventListener("click", eat, { capture: true, once: true }); setTimeout(() => removeEventListener("click", eat, true), 300);
    if (drop) moveSection(sec, drop.kind, drop.before, drop.sub);
  };
  addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
}
// Add a subsection at the end of a section's subsections.
export function addSubsection(sec) {
  const S = store.S, id = uid(sec.kind[0]);
  act(() => {
    const last = kidsOf(S, sec).at(-1) || sec;
    S.sections.splice(S.sections.indexOf(last) + 1, 0, { id, kind: sec.kind, sub: true, title: "New subsection", purpose: "", claims: [] });
    store.sel = id; store.gapScope = "sec";
  });
  requestAnimationFrame(() => { const t = document.getElementById("stitle-" + id); t?.focus(); t?.select(); });
}
// Delete a section straight away (Undo brings it back). Arrows from its claims into other sections go with it;
// its subsections become sections.
export function deleteSection(sec) {
  const S = store.S;
  if (S.sections.length === 1) { toast("A map keeps at least one section"); return; }
  const idx = S.sections.indexOf(sec), name = (sec.kind === "main" ? "§" : "") + labelOf(S, sec) + " " + (sec.title || "Untitled");
  act(() => {
    const gone = new Set(sec.claims.map(c => c.id));
    for (const k of kidsOf(S, sec)) delete k.sub;
    S.sections.splice(idx, 1);
    for (const x of allClaims(S)) x.from = (x.from || []).filter(id => !gone.has(id));
    if (store.sel === sec.id) store.sel = (S.sections[Math.max(0, idx - 1)] || S.sections[0])?.id;
  });
  toast(`Deleted ${name}`, "Undo", undo);
}
// Put a section, with its subsections, before another (by id), or last among its kind when `before` is empty.
// `sub` makes it a subsection of the section above its new place.
export function moveSection(sec, kind, before, sub) {
  const S = store.S, block = [sec, ...kidsOf(S, sec)];
  if (block.some(x => x.id === before)) return;
  act(() => {
    for (const x of block) { S.sections.splice(S.sections.indexOf(x), 1); x.kind = kind; }
    if (sub) sec.sub = true; else delete sec.sub;
    const b = before ? S.sections.findIndex(x => x.id === before) : -1;
    const last = S.sections.map(x => x.kind).lastIndexOf(kind);
    S.sections.splice(b >= 0 ? b : last >= 0 ? last + 1 : S.sections.length, 0, ...block);
  });
}
// Double-click (or double-tap) a section's name in the list to rename it there. The first click selects the section and
// repaints the list, so the second click lands on a new element: the pair is recognised by section and time instead.
let lastTap = { id: null, t: 0 };
// Open a section from the list and leave the page where it is, the list too. A shorter section would make the page
// shorter, which pulls the view up and pushes the (sticky) list up with it, so the section's column keeps at least the
// height that reaches the bottom of the view and of the list.
function keepPlace() {
  const m = els.main, left = els.rail.closest(".left") || els.rail;
  const bottom = Math.max(innerHeight, left.getBoundingClientRect().bottom) - m.getBoundingClientRect().top;
  m.style.minHeight = Math.ceil(bottom) + "px";
}
function openFromRail(sec) { keepPlace(); select(sec.id, null, false); }
// Timed by when each click happened (e.timeStamp), not when it is handled: the first click repaints the page, which can
// take longer than a double-click.
function secondTap(sec, e) {
  const now = e.timeStamp, again = lastTap.id === sec.id && now - lastTap.t < 450;
  lastTap = again ? { id: null, t: 0 } : { id: sec.id, t: now };
  return again;
}
// The name turns into a text field. Enter or leaving it saves; Escape cancels.
// Hover a section's name in the list: its comment, and whether you marked it unsure.
// Each comment and reply on its own line, with who wrote it.
function railTip(sec) {
  const lines = thread(sec).filter(e => (e.note || "").trim()).map(e => (byName(e) ? byName(e) + ": " : "") + e.note.trim());
  const note = lines.join("\n");
  if (!sec.doubt && !note) return null;
  return (sec.doubt ? "Unsure" : "Structure comment") + (!note ? "" : lines.length > 1 || byName(sec) ? ":\n" + note : ": " + note);
}
function renameInRail(sec) {
  const name = els.rail.querySelector(`.ritem[data-sid="${CSS.escape(sec.id)}"] .rname`);
  if (!name) return;
  const inp = h("input", { class: "rname-in", value: sec.title || "", "aria-label": "Section name", placeholder: "Untitled" });
  const stop = e => e.stopPropagation();
  for (const t of ["pointerdown", "click", "dblclick", "keyup"]) inp.addEventListener(t, stop);
  let done = false;
  const finish = save => {
    if (done) return; done = true;
    const v = inp.value.trim();
    if (!save || v === (sec.title || "")) { inp.replaceWith(name); return; }
    act(() => { sec.title = v; });
  };
  inp.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    if (e.key === "Escape") { e.preventDefault(); finish(false); }
    // The field sits inside the list row, a button: Space would also press the row (which repaints the list and ends
    // the renaming), so the space is typed here and the key goes no further.
    if (e.key === " ") { e.preventDefault(); inp.setRangeText(" ", inp.selectionStart, inp.selectionEnd, "end"); }
  });
  inp.addEventListener("blur", () => finish(true));
  name.replaceWith(inp); inp.focus({ preventScroll: true }); inp.select();
}
export function paintRail() {
  const S = store.S;
  const groups = Object.keys(KINDS).map(kind => [
    h("div", { class: "railgrp", "data-kind": kind }, KINDS[kind], h("button", { onclick: () => addSection(kind), "aria-label": "Add a section to " + KINDS[kind] }, "+ add")),
    ...S.sections.filter(x => x.kind === kind).map(sec =>
      h("button", { class: "ritem" + (parentOf(S, sec) ? " sub" : "") + (sec.doubt ? " doubt" : ""), "data-sid": sec.id, "aria-current": String(store.gapScope === "sec" && sec.id === store.sel), title: "Double-click to rename · drag to move",
          onclick: e => { if (e.currentTarget.querySelector(".rname-in")) return; if (secondTap(sec, e)) return renameInRail(sec); store.gapScope = "sec"; openFromRail(sec); }, onpointerdown: e => railDrag(e, sec) },
        h("span", { class: "rlab" }, labelOf(S, sec)), h("span", { class: "rname" + ((sec.note || "").trim() && !sec.resolved ? " noted" : ""), title: railTip(sec) }, sec.title || "Untitled"), mini(sec.claims),
        h("span", { class: "radd", role: "button", "aria-label": "Add a section after this one", title: "Add a section after this one",
          onclick: e => { e.stopPropagation(); addAfter(sec); } }, "+"),
        h("span", { class: "rdel", role: "button", "aria-label": "Delete this section", title: "Delete this section",
          onclick: e => { e.stopPropagation(); deleteSection(sec); } }, "×")))]);
  const gen = h("button", { class: "ritem gen", "aria-current": String(store.gapScope === "all"), title: "All shaky, missing and open claims of the paper",
      onclick: () => { store.gapScope = "all"; paintScope(); } },
    h("span", { class: "rlab" }, "∑"), h("span", { class: "rname" }, "General · all gaps"), mini(allClaims(S)));
  els.rail.replaceChildren(gen, ...groups.flat());
}

// ---------- queue: the Gaps list ----------
export function paintQueue() {
  const S = store.S, all = store.gapScope === "all", secs = all ? S.sections : [secById(S, store.sel)].filter(Boolean);
  const items = k => secs.flatMap(sec => own(sec.claims).map((c, i) => ({ sec, c, n: i + 1 })).filter(x => x.c.status === k));
  const block = k => {
    const list = items(k);
    return [h("div", { class: `qgrp ${k}` }, `${k === "question" ? "Open questions" : SNAME[k]} · ${list.length}`),
      ...list.map(({ sec, c, n }) => h("button", { class: "qitem", onclick: () => select(sec.id, c.id) },
        h("span", { class: "rlab" }, all ? labelOf(S, sec) : n),
        h("span", {}, c.text || "(empty claim)", c.fix && h("span", { class: "qfix" }, "Fix: " + c.fix))))];
  };
  const tot = counts(allClaims(S)), here = items("missing").length + items("shaky").length + items("question").length;
  const sw = h("div", { class: "qscope", role: "group", "aria-label": "Show gaps of" },
    h("button", { "aria-pressed": String(!all), onclick: () => { store.gapScope = "sec"; paintScope(); } }, "This section"),
    h("button", { "aria-pressed": String(all), onclick: () => { store.gapScope = "all"; paintScope(); } }, `All · ${tot.missing + tot.shaky + tot.question}`));
  // Comments after the gaps: first those on the structure (a section's comment), then those on claims of any status.
  const allStructure = secs.filter(sec => (sec.note || "").trim() || sec.doubt);
  const onStructure = allStructure.filter(sec => !sec.resolved);
  const resStructure = allStructure.filter(sec => sec.resolved && (sec.note || "").trim());
  // Tables' comments too, labelled T1, T2…
  const allCommented = secs.flatMap(sec => [...own(sec.claims).map((c, i) => ({ sec, c, n: i + 1 })), ...sec.claims.filter(c => c.fig === "table").map(c => ({ sec, c, n: figLabel(S, c) }))]
    .filter(x => (x.c.note || "").trim()));
  const commented = allCommented.filter(x => !x.c.resolved);
  const resCommented = allCommented.filter(x => x.c.resolved);
  // A comment in the list: who wrote it, its text, and how many replies it has.
  const said = o => {
    const n = (o.replies || []).length;
    return " " + (byName(o) ? byName(o) + ": " : "") + o.note.trim() + (n ? ` · ${n} ${n === 1 ? "reply" : "replies"}` : "");
  };
  const renderStructure = (sec, res) => h("button", { class: "qitem" + (res ? " resolved" : ""), onclick: () => { store.gapScope = "sec"; select(sec.id); } },
    h("span", { class: "rlab" }, labelOf(S, sec)),
    h("span", {}, h("span", { class: "qcomment" }, bubbleIcon(), res ? " ✓" : "", (sec.note || "").trim() ? said(sec) : " Marked unsure"), (sec.doubt ? "Unsure · " : "Structure · ") + (sec.title || "Untitled")));
  const renderCommented = ({ sec, c, n }, res) => h("button", { class: "qitem" + (res ? " resolved" : ""), onclick: () => select(sec.id, c.id) },
    h("span", { class: "rlab" }, all && !c.fig ? labelOf(S, sec) : n),
    h("span", {}, h("span", { class: "qcomment" }, bubbleIcon(), res ? " ✓" : "", said(c)), c.fig ? c.caption || "Table" : c.text || "(empty claim)"));
  const resTotal = resStructure.length + resCommented.length;
  const activeCount = commented.length + onStructure.length;
  const comments = activeCount || resTotal ? [
    ...(activeCount ? [h("div", { class: "qgrp cmts" }, `Comments · ${activeCount}`),
      ...onStructure.map(sec => renderStructure(sec, false)),
      ...commented.map(x => renderCommented(x, false))] : []),
    ...(resTotal ? [h("button", { class: "qresolved-toggle", onclick: () => { store.showResolved = !store.showResolved; paintQueue(); } },
      store.showResolved ? `Hide resolved (${resTotal})` : `Show resolved (${resTotal})`),
      ...(store.showResolved ? [...resStructure.map(sec => renderStructure(sec, true)), ...resCommented.map(x => renderCommented(x, true))] : [])] : []),
  ] : [];
  els.queue.replaceChildren(h("h2", {}, "Gaps"), h("div", { class: "qwhere" }, scopeName()), sw,
    h("p", {}, S.mode === "plan" ? "Claims still to be backed in your paper." : S.mode === "review" ? "Points the authors should answer, with what would fix each." : "Claims the paper supports weakly or not at all."),
    ...(here ? [...block("missing"), ...block("shaky"), ...block("question")] : [h("div", { class: "qnone" }, all ? "No shaky, missing or open claims." : "Nothing shaky, missing or open in this section.")]),
    ...comments);
}
