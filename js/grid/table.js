// Table cards: a figure of the paper (results of an experiment, a comparison) that sits among the claim cards.
// A table is stored as a card with `fig: "table"`, `cells` (rows of rich text, the first row is the header) and an
// optional caption. It moves and takes arrows like a claim (a claim can rest on a table), has no status, and is not
// counted with the claims. Tables are numbered T1, T2… across the paper.
//
// Editing, without extra buttons: every cell is a rich field (bold, colours, formulas, @ mentions). Tab and Shift+Tab
// go to the next and previous cell, Enter to the cell below (Shift+Enter starts a new line inside a cell); Tab in the
// last cell or Enter in the last row adds a row. "+" at the right edge and "+ row" under the table (on hover) add a
// column or a row. A row or a column left empty disappears when you leave the table.
// Pasting cells copied from a spreadsheet (tab-separated) into a cell fills the table from there; pasting them while
// no field is being edited makes a new table in the open section.
// "Chart" under the table (on hover) draws the table as a chart instead (see chart.js); "Table" under the chart goes back.

import { h } from "../ui/dom.js";
import { store, act, changed, snapshot } from "../state/store.js";
import { uid, secById, figNo } from "../state/model.js";
import { richField, richOf, richPlain, esc } from "../ui/richtext.js";
import { drawArrows } from "./arrows.js";
import { drawChart, CHARTS } from "./chart.js";

const blank = n => Array.from({ length: n }, () => "");
const plain = html => richPlain(html || "").trim();
// Text copied from a spreadsheet -> rows of cells, or null if it is not a grid (needs a tab, or several lines).
export function parseGrid(text) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  if (!lines.some(l => l.includes("\t"))) return null;
  const rows = lines.map(l => l.split("\t"));
  const w = Math.max(...rows.map(r => r.length));
  return rows.map(r => [...r, ...blank(w - r.length)].map(x => esc(x.trim())));
}

// A new table at the end of the open section: `cells` (escaped text) or an empty 3×3 grid. Returns its id.
export function addTable(sec, cells) {
  const id = uid("t");
  act(() => sec.claims.push({ id, fig: "table", row: sec.claims.length ? sec.claims.at(-1).row + 1 : 0, from: [], evidence: [],
    cells: cells || [blank(3), blank(3), blank(3)] }));
  focusCell(id, 0, 0);
  return id;
}

// Put the cursor at the end of a cell: at once (the page is drawn again synchronously after a change), or after the
// next paint if the cell is not there yet.
function focusCell(id, r, k, later) {
  const el = document.getElementById(`tc-${id}-${r}-${k}`);
  if (!el) { if (!later) requestAnimationFrame(() => focusCell(id, r, k, true)); return; }
  el.focus({ preventScroll: true });
  const rg = document.createRange(); rg.selectNodeContents(el); rg.collapse(false);
  const sl = getSelection(); sl.removeAllRanges(); sl.addRange(rg);
  el.scrollIntoView({ block: "nearest" });
}

// Drop the rows (not the header) and columns that are empty, unless the whole table is empty.
function trim(c) {
  const t = c.cells.map(r => r.map(plain));
  if (t.every(r => r.every(x => !x))) return false;
  const rows = t.map((r, i) => i === 0 || r.some(Boolean));
  const cols = t[0].map((_, k) => t.some(r => r[k]));
  if (rows.every(Boolean) && cols.every(Boolean)) return false;
  act(() => { c.cells = c.cells.filter((_, i) => rows[i]).map(r => r.filter((_, k) => cols[k])); });
  return true;
}

export function tableCard(sec, c, numButton, deleteCard, meta) {
  const S = store.S, n = figNo(S, c), rows = c.cells.length, cols = c.cells[0].length;
  const addRow = at => { act(() => c.cells.splice(at, 0, blank(cols))); };
  const addCol = at => { act(() => c.cells.forEach(r => r.splice(at, 0, ""))); };
  const cell = (r, k) => {
    const el = richField({ id: `tc-${c.id}-${r}-${k}`, cls: "fcell", html: c.cells[r][k], placeholder: "",
      label: `Table ${n}, ${r ? "row " + r : "header"}, column ${k + 1}`, snapKey: `tc${c.id}-${r}-${k}`,
      onchange: html => { c.cells[r][k] = html; changed(); drawArrows(); } });
    // Capture phase, so these keys win over the field's own (Enter would add a line break); the @ list, when open,
    // has its keys first.
    el.addEventListener("keydown", e => {
      if (e.defaultPrevented || e.isComposing) return;
      const go = (rr, kk) => { e.preventDefault(); e.stopImmediatePropagation(); focusCell(c.id, rr, kk); };
      if (e.key === "Tab" && !e.shiftKey) {
        if (k + 1 < cols) return go(r, k + 1);
        if (r + 1 < rows) return go(r + 1, 0);
        e.preventDefault(); e.stopImmediatePropagation(); addRow(rows); return focusCell(c.id, rows, 0);
      }
      if (e.key === "Tab" && e.shiftKey) {
        if (k > 0) return go(r, k - 1);
        if (r > 0) return go(r - 1, cols - 1);
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        if (r + 1 < rows) return go(r + 1, k);
        e.preventDefault(); e.stopImmediatePropagation(); addRow(rows); return focusCell(c.id, rows, k);
      }
    }, true);
    // Cells copied from a spreadsheet fill the table from this cell on, growing it as needed.
    el.addEventListener("paste", e => {
      const g = parseGrid(e.clipboardData.getData("text/plain"));
      if (!g || (g.length === 1 && g[0].length === 1)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      act(() => {
        const need = Math.max(cols, k + g[0].length);
        for (const row of c.cells) while (row.length < need) row.push("");
        while (c.cells.length < r + g.length) c.cells.push(blank(need));
        g.forEach((row, i) => row.forEach((x, j) => { c.cells[r + i][k + j] = x; }));
      });
      focusCell(c.id, r + g.length - 1, k + g[0].length - 1);
    }, true);
    return h(r ? "td" : "th", {}, el);
  };
  const table = h("table", { class: "ftable" }, ...c.cells.map((row, r) => h("tr", {}, ...row.map((_, k) => cell(r, k)))));
  const wrap = h("div", { class: "fwrap" },
    h("div", { class: "fscroll" }, table),
    h("button", { class: "fadd col", title: "Add a column", "aria-label": "Add a column", onclick: () => { addCol(cols); focusCell(c.id, 0, cols); } }, "+"),
    h("div", { class: "ffoot" },
      h("button", { class: "fadd row", title: "Add a row", "aria-label": "Add a row", onclick: () => { addRow(rows); focusCell(c.id, rows, 0); } }, "+ row"),
      h("button", { class: "fadd view", id: "fview-" + c.id, title: "Draw this table as a chart", onclick: () => setView(c, "chart") }, "Chart")));
  // Leaving the table: empty rows and columns go.
  wrap.addEventListener("focusout", e => {
    if (wrap.contains(e.relatedTarget)) return;
    // Not when the table was just drawn again (a row added): the old one is gone from the page then.
    setTimeout(() => { if (wrap.isConnected && !wrap.contains(document.activeElement) && secById(store.S, sec.id)?.claims.includes(c)) trim(c); });
  });
  const caption = richField({ id: "fcap-" + c.id, cls: "fcap", html: richOf(c, "captionHtml", "caption"), placeholder: "Caption",
    label: `Caption of table ${n}`, snapKey: "fcap" + c.id,
    onchange: (html, txt) => { if (txt) { c.captionHtml = html; c.caption = txt; } else { delete c.captionHtml; delete c.caption; } changed(); } });
  // The table's name, beside ▾: folded (▸), the table shows only its name. Kept with the map (`name`, `fold`).
  const head = foldHead(c, `table ${n}`, `Table ${n} (${rows - 1} × ${cols})`, changed);
  return h("article", { class: "claim figcard" + (c.fold ? " folded" : ""), "data-cid": c.id,
      onmouseenter: () => drawArrows(c.id), onmouseleave: () => drawArrows() },
    numButton(sec, c, "T" + n, `Table ${n}`),
    h("div", { class: "cbody" }, head, !c.fold && (c.view === "chart" ? chartPart(c, n) : wrap), !c.fold && caption, !c.fold && meta?.meta, !c.fold && meta?.box),
    h("button", { class: "tbtn x", "aria-label": "Delete table", title: "Delete table", onclick: () => deleteCard(c, "Table deleted") }, "×"));
}

// ▾ / ▸ and the name of a card that folds away. Open: ▾, the name as a rich text field (select text for bold, colours…;
// stored as `nameHtml` and plain `name`), and Aa for its size (`nameSize`: 1 large, 2 larger). Folded: ▸ and the
// name (or `fallback`); a click anywhere on it opens the card again. `save` keeps a typed name.
const SIZES = ["normal", "large", "larger"];
export function foldHead(c, what, fallback, save) {
  const toggle = () => { act(() => { if (c.fold) delete c.fold; else c.fold = true; }); requestAnimationFrame(() => document.getElementById("ffold-" + c.id)?.focus({ preventScroll: true })); };
  const tri = h("span", { class: "tri", "aria-hidden": "true" }, "▶");
  const size = " fs" + (c.nameSize || 0);
  if (c.fold) {
    const sum = h("span", { class: "fsum" + size + (c.name ? " rich" : " unnamed") });
    if (c.name) sum.innerHTML = richOf(c, "nameHtml", "name"); else sum.textContent = fallback;
    return h("button", { class: "ffold folded", id: "ffold-" + c.id, "aria-expanded": "false", title: "Show the " + what.replace(/ \d+$/, ""), onclick: toggle }, tri, sum);
  }
  const name = richField({ id: "fname-" + c.id, cls: "fname" + size, html: richOf(c, "nameHtml", "name"), placeholder: "Name (shown when folded)",
    label: `Name of ${what}`, snapKey: "fname" + c.id,
    onchange: (html, txt) => { txt = txt.replace(/\s+/g, " ").trim(); if (txt) { c.name = txt; c.nameHtml = html; } else { delete c.name; delete c.nameHtml; } save(c); } });
  // A name is one line: Enter leaves the field.
  name.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); e.stopImmediatePropagation(); name.blur(); } }, true);
  const k = c.nameSize || 0, next = (k + 1) % SIZES.length;
  return h("div", { class: "fhead" },
    h("button", { class: "ffold", id: "ffold-" + c.id, "aria-expanded": "true", "aria-label": `Hide ${what}`, title: "Hide it, showing only its name", onclick: toggle }, tri),
    name,
    h("button", { class: "fsize", "aria-label": `Name size: ${SIZES[k]}`, title: `Name size: ${SIZES[k]} → ${SIZES[next]}`,
      onclick: () => act(() => { if (next) c.nameSize = next; else delete c.nameSize; }) }, h("span", { "aria-hidden": "true" }, "A", h("small", {}, "a"))));
}

// Switch a table card between its cells and its chart; choose the kind of chart.
function setView(c, view) {
  act(() => { if (view === "chart") c.view = "chart"; else delete c.view; });
  document.getElementById((view === "chart" ? "ftable-" : "fview-") + c.id)?.focus({ preventScroll: true });
}
function chartPart(c, n) {
  const kind = CHARTS[c.chart] ? c.chart : "bar";
  return h("div", { class: "fwrap chart" }, drawChart(c.cells, kind, `Table ${n}`),
    h("div", { class: "ffoot" },
      h("div", { class: "fkinds", role: "group", "aria-label": "Kind of chart" },
        ...Object.entries(CHARTS).map(([k, label]) => h("button", { class: "fadd", "aria-pressed": String(k === kind),
          onclick: () => act(() => { if (k === "bar") delete c.chart; else c.chart = k; }) }, label))),
      h("button", { class: "fadd view", id: "ftable-" + c.id, title: "Show the table, to edit the numbers", onclick: () => setView(c, "table") }, "Table")));
}

// Cells copied from a spreadsheet and pasted while no field is being edited: a new table in the open section.
addEventListener("paste", e => {
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  const sec = store.S && secById(store.S, store.sel);
  const g = sec && parseGrid(e.clipboardData && e.clipboardData.getData("text/plain"));
  if (!g || (g.length < 2 && g[0].length < 2)) return;
  e.preventDefault();
  addTable(sec, g);
});
