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
