// Arrows between claim cards: from each premise (a claim listed in another claim's `from`) to the claim resting on it.
// Below -> down from the bottom edge; same line -> side to side, or a hop over the cards in between.
// Positions are read from the screen, so the arrows follow the layout at any width.

import { s } from "../ui/dom.js";
import { store } from "../state/store.js";
import { secById } from "../state/model.js";

let observer = null;
// Redraw whenever the claim area changes size.
export function watchClaims(box) {
  observer?.disconnect();
  if (window.ResizeObserver) { observer = new ResizeObserver(() => drawArrows()); observer.observe(box); }
  requestAnimationFrame(() => drawArrows());
}

// `hotId`: a claim being hovered; its arrows are drawn on top in the accent colour.
export function drawArrows(hotId) {
  const box = document.getElementById("claims"); if (!box || box.querySelector(".dragging")) return;
  box.querySelector(".arrows")?.remove();
  const sec = secById(store.S, store.sel); if (!sec) return;
  const br = box.getBoundingClientRect(), W = br.width, R = {};
  const rel = r => ({ l: r.left - br.left, r: r.right - br.left, t: r.top - br.top, b: r.bottom - br.top, cx: r.left - br.left + r.width / 2 });
  // Visual lines (on a phone one row of the model can wrap into several lines, so lines are read from the screen).
  const lines = [];
  box.querySelectorAll(".claim").forEach(el => {
    const q = rel(el.getBoundingClientRect());
    let L = lines.find(x => Math.abs(x.t - q.t) < 6);
    if (!L) lines.push(L = { t: q.t, b: q.b }); else L.b = Math.max(L.b, q.b);
    R[el.dataset.cid] = q;
  });
  if (!lines.length) return;
  lines.sort((x, y) => x.t - y.t);
  lines.forEach((L, i) => { for (const q of Object.values(R)) if (Math.abs(q.t - L.t) < 6) q.line = i; });
  const below = i => lines[i + 1] ? (lines[i].b + lines[i + 1].t) / 2 : lines[i].b + 14;
  const above = i => i ? below(i - 1) : lines[0].t - 18;

  const edges = [];
  for (const c of sec.claims) for (const f of (c.from || [])) if (R[f] && R[c.id]) edges.push({ f, to: c.id, P: R[f], C: R[c.id] });
  // Each conclusion gets its own horizontal track in a gap, so premises merge into one trunk and different trunks never overlap.
  const tracks = {};
  const trackY = (gapY, key) => {
    const g = tracks[gapY] = tracks[gapY] || [];
    if (!g.includes(key)) g.push(key);
    return () => gapY + (g.indexOf(key) - (g.length - 1) / 2) * 7;
  };
  // Arrows that skip a line run down the shortest clear vertical corridor: straight down if nothing is in the way,
  // otherwise through a gap between cards, and along the page edge only when no gap is free.
  // Arrows from one premise share a corridor (one trunk); different trunks in one corridor sit side by side.
  const corridors = {};
  const laneX = (x, key) => {
    const k = Math.round(x), g = corridors[k] = corridors[k] || [];
    if (!g.includes(key)) g.push(key);
    return () => x + (g.indexOf(key) - (g.length - 1) / 2) * 6;
  };
  function corridor(P, C) {
    const lo = Math.min(P.line, C.line), hi = Math.max(P.line, C.line);
    const mid = Object.values(R).filter(q => q.line > lo && q.line < hi);
    const cand = [P.cx, C.cx, 10, W - 10];
    for (let i = lo + 1; i < hi; i++) {
      const row = mid.filter(q => q.line === i).sort((a, b) => a.l - b.l);
      for (let j = 1; j < row.length; j++) cand.push((row[j - 1].r + row[j].l) / 2);
    }
    const clear = x => mid.every(q => x < q.l - 8 || x > q.r + 8);
    return cand.filter(clear).sort((a, b) => (Math.abs(a - P.cx) + Math.abs(a - C.cx)) - (Math.abs(b - P.cx) + Math.abs(b - C.cx)) || Math.abs(a - C.cx) - Math.abs(b - C.cx))[0] ?? 10;
  }
  for (const e of edges) {
    const { P, C } = e, dl = C.line - P.line;
    if (dl === 1) e.plan = { kind: "down", y: trackY(below(P.line), "in" + e.to) };
    else if (dl === -1) e.plan = { kind: "up", y: trackY(above(P.line), "in" + e.to) };
    else if (dl === 0) {
      const lo = Math.min(P.cx, C.cx), hi = Math.max(P.cx, C.cx);
      const between = Object.values(R).some(q => q.line === P.line && q.cx > lo + 1 && q.cx < hi - 1);
      e.plan = between ? { kind: "hop", y: trackY(lines[P.line].t - 30, "hop" + e.to) } : { kind: "side" };
    }
    else if (dl > 1) e.plan = { kind: "lane", dir: 1, x: laneX(corridor(P, C), "out" + e.f), y1: trackY(below(P.line), "out" + e.f), y2: trackY(above(C.line), "in" + e.to) };
    else e.plan = { kind: "lane", dir: -1, x: laneX(corridor(P, C), "out" + e.f), y1: trackY(above(P.line), "out" + e.f), y2: trackY(below(C.line), "in" + e.to) };
  }
  const svg = s("svg", { class: "arrows", width: W, height: br.height, "aria-hidden": "true" });
  const drawn = [];
  for (const e of edges) {
    const { P, C, plan } = e;
    const down = plan.kind === "down" || plan.kind === "hop" || (plan.kind === "lane" && plan.dir > 0);
    const px = P.cx, cx = C.cx;
    const y0 = plan.kind === "down" || (plan.kind === "lane" && plan.dir > 0) ? P.b : P.t;
    const y3 = down ? C.t : C.b;
    let pts;
    const hot = hotId && (hotId === e.to || hotId === e.f) ? "hot" : "";
    if (plan.kind === "side") {
      const y = (Math.max(P.t, C.t) + Math.min(P.b, C.b)) / 2, right = C.cx > P.cx;
      const x0 = right ? P.r : P.l, x1 = right ? C.l : C.r;
      drawn.push({ hot, d: roundPath([[x0, y], [x1, y]], 8, 7), head: headAt(x1, y, right ? 1 : -1, 0) });
      continue;
    }
    if (plan.kind === "lane") {
      const lx = plan.x();
      pts = [[px, y0], [px, plan.y1()], [lx, plan.y1()], [lx, plan.y2()], [cx, plan.y2()], [cx, y3]];
    } else pts = [[px, y0], [px, plan.y()], [cx, plan.y()], [cx, y3]];
    drawn.push({ hot, d: roundPath(pts, 6, 7), head: headAt(cx, y3, 0, down ? 1 : -1) });
  }
  drawn.sort((x, y) => (x.hot ? 1 : 0) - (y.hot ? 1 : 0));
  for (const x of drawn) svg.append(s("path", { class: x.hot, d: x.d }), s("path", { class: "head " + x.hot, d: x.head }));
  box.prepend(svg);
}

// Polyline with rounded corners; the last segment stops `trim` px short so the arrowhead sits on the card edge.
function roundPath(pts, r, trim) {
  const P = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.5).map(p => p.slice());
  if (P.length < 2) return "";
  { const z = P[P.length - 1], y = P[P.length - 2], L = Math.hypot(z[0] - y[0], z[1] - y[1]) || 1;
    z[0] -= (z[0] - y[0]) / L * trim; z[1] -= (z[1] - y[1]) / L * trim; }
  let d = `M${P[0][0]} ${P[0][1]}`;
  for (let i = 1; i < P.length - 1; i++) {
    const [ax, ay] = P[i - 1], [bx, by] = P[i], [cx, cy] = P[i + 1];
    const l1 = Math.hypot(bx - ax, by - ay), l2 = Math.hypot(cx - bx, cy - by), k = Math.min(r, l1 / 2, l2 / 2);
    if (!l1 || !l2) continue;
    d += ` L${bx - (bx - ax) / l1 * k} ${by - (by - ay) / l1 * k} Q${bx} ${by} ${bx + (cx - bx) / l2 * k} ${by + (cy - by) / l2 * k}`;
  }
  const z = P[P.length - 1];
  return d + ` L${z[0]} ${z[1]}`;
}
function headAt(x, y, dx, dy) {
  const tx = x - dx, ty = y - dy, bx = tx - dx * 8, by = ty - dy * 8;
  return `M${tx} ${ty}L${bx - dy * 4.5} ${by + dx * 4.5}L${bx + dy * 4.5} ${by - dx * 4.5}z`;
}
