// Small DOM helpers: h() builds HTML elements, s() builds SVG elements, toast() shows a short message.

// h("button", { class: "x", onclick: fn }, "Label", child, …). Attributes that are null or false are skipped;
// "on…" attributes become event listeners; `value` is set as a property.
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

const svgNS = "http://www.w3.org/2000/svg";
export function s(tag, attrs, ...kids) {
  const el = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) { if (k.startsWith("on")) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v); }
  for (const c of kids) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

// A small hand-drawn speech bubble (the comment mark), in the current text colour.
export const bubbleIcon = () => s("svg", { class: "bubble", viewBox: "0 0 18 16", width: 17, height: 15, "aria-hidden": "true" },
  s("path", { d: "M3.4 2.9C6 1.6 11.6 1.4 14.3 2.8c1.9 1 2.1 4.6.5 6.1-1.5 1.4-4.9 1.8-7.2 1.4l-3.9 3.3.8-3.6C2.4 9.2 1.6 7.4 1.9 5.6c.1-1.1.6-2.1 1.5-2.7z",
    fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linejoin": "round", "stroke-linecap": "round" }));
// A pencil, drawn to fill its 16×16 box evenly (its outline spans 2.75…13.25 both ways), so it centres like the colour dot.
export const pencilIcon = () => s("svg", { class: "pencil", viewBox: "0 0 16 16", width: 12, height: 12, "aria-hidden": "true" },
  s("path", { d: "M2.75 13.25l1-3.5 7-7 2.5 2.5-7 7zM9.25 4.25l2.5 2.5",
    fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linejoin": "round", "stroke-linecap": "round" }));

let toastTimer;
// A message at the bottom of the screen for a few seconds, with an optional action button ("Undo").
export function toast(msg, actionLabel, action) {
  document.querySelector(".toast")?.remove();
  const t = h("div", { class: "toast", role: "status" }, msg,
    actionLabel && h("button", { onclick: () => { t.remove(); action(); } }, actionLabel));
  document.body.append(t);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.remove(), 4500);
}

// A centred dialog box. Returns a close() function. Clicking outside the box or pressing Escape closes it.
export function dialog(title, ...body) {
  const close = () => { ov.remove(); removeEventListener("keydown", esc); };
  const esc = e => { if (e.key === "Escape") close(); };
  const ov = h("div", { class: "overlay", onclick: e => { if (e.target === ov) close(); } },
    h("div", { class: "box", role: "dialog", "aria-modal": "true", "aria-label": title },
      h("div", { class: "boxhead" }, h("strong", {}, title), h("button", { class: "ibtn", onclick: () => close(), "aria-label": "Close" }, "×")),
      ...body));
  document.body.append(ov); addEventListener("keydown", esc);
  return close;
}

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
