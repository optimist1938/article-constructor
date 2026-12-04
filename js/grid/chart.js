// A table drawn as a chart. A table card shows its cells or, switched with "Chart" under the table, a chart drawn
// from them; the cells stay the data, so editing means switching back to the table. Stored on the card as
// `view: "chart"` (absent: the table) and `chart`: "bar" (the default, absent), "line" or "dot".
//
// What is drawn: the first column names the rows (the categories along the bottom); every other column holding numbers
// is one series, named by its header. A cell's number is the first number in its text ("20.4°", "1.3 ± 0.2", "45%"),
// so a cell may keep its unit. A table whose only numbers are in the first column draws that column, rows numbered.
// Up to eight series; more columns are left out with a note.
//
// The look follows the data-viz rules this app uses: one y-axis, recessive hairline grid, bars at most 24px wide
// with a 4px rounded end and a 2px gap, 2px lines, dots with a ring in the card colour, a legend for two or more series,
// values only at bar tips (one series) and line ends, and a tooltip per row on hover. The series colours are a
// palette checked for colour-blind readers, in a light and a dark set. In the Sketch look the marks wobble.

import { h, s } from "../ui/dom.js";
import { richPlain } from "../ui/richtext.js";

export const CHARTS = { bar: "Bars", line: "Lines", dot: "Dots" };
const SLOTS = 8;
const W = 520, H = 232, M = { l: 46, r: 16, t: 14, b: 30 };

const plain = x => richPlain(x || "").replace(/\s+/g, " ").trim();
// The first number in a cell's text, or null. "1,234" is a thousand and more; "1,5" is one and a half.
export function cellNumber(text) {
  const t = String(text || "").replace(/−/g, "-").replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/(\d),(\d)/g, "$1.$2");
  const m = t.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/i);
  return m ? parseFloat(m[0]) : null;
}

// Cells -> { labels, series: [{ name, slot, values, texts }], more } (empty rows are skipped).
export function chartData(cells) {
  const head = cells[0].map(plain), body = cells.slice(1).filter(r => r.some(x => plain(x)));
  const vals = body.map(r => r.map(x => cellNumber(plain(x))));
  const numeric = k => vals.some(r => r[k] != null);
  let cols = head.map((_, k) => k).filter(k => k > 0 && numeric(k)), named = true;
  if (!cols.length && numeric(0)) { cols = [0]; named = false; }
  const more = Math.max(0, cols.length - SLOTS);
  return {
    labels: body.map((r, i) => named ? plain(r[0]) || "Row " + (i + 1) : String(i + 1)),
    series: cols.slice(0, SLOTS).map((k, j) => ({ name: head[k] || "Column " + (k + 1), slot: j + 1, values: vals.map(r => r[k]), texts: body.map(r => plain(r[k])) })),
    more,
  };
}

// Round tick values covering lo…hi, about `n` steps.
function ticks(lo, hi, n = 4) {
  if (lo === hi) { const d = Math.abs(lo) || 1; lo -= d / 2; hi += d / 2; }
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * p).find(x => x >= raw * 0.999);
  const out = [];
  for (let v = Math.floor(lo / step + 1e-9) * step; v <= hi + step * 0.999; v += step) { out.push(+v.toFixed(10)); if (v >= hi - 1e-9) break; }
  return out;
}
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const fmt = (v, top) => Math.abs(top) >= 10000 ? compact.format(v) : v.toLocaleString("en-US", { maximumFractionDigits: 3 });
const clip = (t, n) => t.length > n ? t.slice(0, Math.max(1, n - 1)) + "…" : t;

// A bar from the baseline y `b` to the value's y `v`, rounded (r) at the value's end only.
function barPath(x, w, b, v) {
  const up = v <= b, hgt = Math.abs(b - v), r = Math.min(4, w / 2, hgt);
  if (hgt < 0.5) return `M${x} ${b}h${w}`;
  return up
    ? `M${x} ${b}V${v + r}Q${x} ${v} ${x + r} ${v}H${x + w - r}Q${x + w} ${v} ${x + w} ${v + r}V${b}Z`
    : `M${x} ${b}V${v - r}Q${x} ${v} ${x + r} ${v}H${x + w - r}Q${x + w} ${v} ${x + w} ${v - r}V${b}Z`;
}

// One tooltip for every chart: the row's name and each series' value as written in the table.
let tipEl = null;
function showTip(e, d, i) {
  if (!tipEl) { tipEl = h("div", { class: "ctip", role: "tooltip" }); document.body.append(tipEl); }
  tipEl.replaceChildren(h("b", {}, d.labels[i]),
    ...d.series.map(x => h("div", {}, h("i", { class: "sw", style: `background:var(--s${x.slot})` }), d.series.length > 1 ? x.name + ": " : "", x.texts[i] || "–")));
  tipEl.classList.add("on");
  const W2 = tipEl.offsetWidth, H2 = tipEl.offsetHeight;
  tipEl.style.left = Math.max(8, Math.min(innerWidth - W2 - 8, e.clientX + 14)) + "px";
  tipEl.style.top = (e.clientY - H2 - 12 > 8 ? e.clientY - H2 - 12 : e.clientY + 16) + "px";
}
const hideTip = () => tipEl && tipEl.classList.remove("on");
addEventListener("scroll", hideTip, { passive: true });

// The chart of a table card's cells, as `kind`. Returns an element (the chart, or a line saying there is nothing to draw).
export function drawChart(cells, kind, name) {
  const d = chartData(cells);
  if (!d.series.length || !d.labels.length)
    return h("div", { class: "fchart-empty" }, "Nothing to draw yet: put numbers in the columns after the first, one row per item.");
  kind = CHARTS[kind] ? kind : "bar";
  const all = d.series.flatMap(x => x.values).filter(v => v != null);
  let lo = Math.min(...all), hi = Math.max(...all);
  if (kind === "bar") { lo = Math.min(0, lo); hi = Math.max(0, hi); }   // bars grow from zero
  const tk = ticks(lo, hi), y0 = tk[0], y1 = tk.at(-1);
  const n = d.labels.length, px = W - M.l - M.r, py = H - M.t - M.b, band = px / n;
  const Y = v => M.t + py * (1 - (v - y0) / (y1 - y0)), X = i => M.l + band * (i + 0.5);
  const svg = s("svg", { class: "fchart-svg", viewBox: `0 0 ${W} ${H}`, role: "img",
    "aria-label": `${name}: ${d.series.map(x => x.name).join(", ")} for ${d.labels.join(", ")}` });
  // Grid and axes, quiet.
  for (const v of tk) {
    svg.append(s("line", { class: v === 0 && kind === "bar" ? "axis" : "grid", x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v) }));
    svg.append(s("text", { class: "tick", x: M.l - 7, y: Y(v) + 4, "text-anchor": "end" }, fmt(v, Math.max(Math.abs(y0), Math.abs(y1)))));
  }
  const room = Math.max(3, Math.floor(band / 6.4));
  d.labels.forEach((t, i) => svg.append(s("text", { class: "tick xl", x: X(i), y: H - M.b + 17, "text-anchor": "middle" }, clip(t, room))));
  const plot = s("g", { class: "plot" }), labels = s("g", {});
  const top = Math.max(Math.abs(y0), Math.abs(y1));
  if (kind === "bar") {
    const m = d.series.length, bw = Math.max(2, Math.min(24, (band * 0.74 - 2 * (m - 1)) / m)), tot = bw * m + 2 * (m - 1);
    d.series.forEach((x, j) => x.values.forEach((v, i) => {
      if (v == null) return;
      const bx = X(i) - tot / 2 + j * (bw + 2);
      plot.append(s("path", { class: "bar", d: barPath(bx, bw, Y(Math.max(y0, Math.min(0, y1))), Y(v)), fill: `var(--s${x.slot})` }));
      if (m === 1 && n <= 12) labels.append(s("text", { class: "vlab", x: bx + bw / 2, y: v >= 0 ? Y(v) - 5 : Y(v) + 13, "text-anchor": "middle" }, fmt(v, top)));
    }));
  } else {
    const ends = [];
    for (const x of d.series) {
      const pts = x.values.map((v, i) => v == null ? null : [X(i), Y(v)]);
      if (kind === "line") {
        let path = "", pen = false;
        for (const p of pts) { if (!p) { pen = false; continue; } path += (pen ? "L" : "M") + p[0] + " " + p[1]; pen = true; }
        plot.append(s("path", { class: "line", d: path, stroke: `var(--s${x.slot})` }));
      }
      pts.forEach(p => p && plot.append(s("circle", { class: "dot", cx: p[0], cy: p[1], r: kind === "dot" ? 5 : 4, fill: `var(--s${x.slot})` })));
      // A line's value at its end.
      const last = kind === "line" ? pts.map((p, i) => p && i).filter(i => i !== false && i != null).at(-1) : null;
      if (last != null) ends.push({ x: pts[last][0], y: pts[last][1] - 9, t: fmt(x.values[last], top) });
    }
    // End values that would touch are left to the legend and the tooltip, not stacked apart from their lines.
    const clash = ends.some((a, i) => ends.some((b, j) => j > i && Math.abs(a.x - b.x) < 34 && Math.abs(a.y - b.y) < 30));   // a label above one end must clear the other end's dot too
    if (!clash) for (const e of ends) labels.append(s("text", { class: "vlab", x: e.x, y: e.y, "text-anchor": "middle" }, e.t));
  }
  svg.append(plot, labels);
  // Hover: one target per row, the full height of the plot, bigger than any mark.
  const guide = s("line", { class: "guide", y1: M.t, y2: M.t + py, x1: 0, x2: 0 });
  if (kind !== "bar") svg.append(guide);
  d.labels.forEach((_, i) => svg.append(s("rect", { class: "hit", x: M.l + band * i, y: M.t, width: band, height: py,
    onpointermove: e => { showTip(e, d, i); guide.setAttribute("x1", X(i)); guide.setAttribute("x2", X(i)); svg.classList.add("hover"); },
    onpointerleave: () => { hideTip(); svg.classList.remove("hover"); } })));
  const legend = d.series.length > 1 && h("div", { class: "flegend" },
    ...d.series.map(x => h("span", {}, h("i", { class: "sw", style: `background:var(--s${x.slot})` }), x.name)));
  return h("div", { class: "fchart" }, legend, svg,
    d.more ? h("div", { class: "fchart-note" }, `${d.more} more column${d.more > 1 ? "s" : ""} not drawn (eight at most)`) : null);
}
