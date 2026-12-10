// Typst formulas in text: "$x^2$" is drawn as a formula, "$ x^2 $" (spaces inside) as a formula on its own line.
// The text keeps the source: a formula is stored as the "$…$" you typed, so the outline, exports and plain text keep it.
// In a field, typing the closing "$" draws it; clicking a formula opens its source in place, and it is drawn again
// when the caret leaves it. "\$" is a plain dollar sign.
//
// The Typst compiler (WebAssembly, typst.ts) is loaded from the jsDelivr CDN the first time a formula appears, with
// the Sketch look's hand-writing font (Patrick Hand). Nothing loads for a map without formulas. In the Sketch look,
// letters and digits are drawn in that font with a slight wobble; signs it lacks (∫, √, Σ, Greek) come from the math font.

const V = "0.7.0";
const LIB = `https://cdn.jsdelivr.net/npm/@myriaddreamin/typst.ts@${V}/dist/esm/contrib/all-in-one-lite.bundle.js`;
const COMPILER = `https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-web-compiler@${V}/pkg/typst_ts_web_compiler_bg.wasm`;
const RENDERER = `https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-renderer@${V}/pkg/typst_ts_renderer_bg.wasm`;
const HAND_FONT = "https://cdn.jsdelivr.net/fontsource/fonts/patrick-hand@5.3.0/latin-400-normal.ttf";

// A formula in text: "$" … "$", not "\$", no line break inside, not empty.
export const MATH_RE = /(?<!\\)\$[^$\n]*?[^\s$\\][^$\n]*?(?<!\\)\$/g;
const isDisplay = src => /^\$\s[\s\S]*\s\$$/.test(src);
const hand = () => document.documentElement.dataset.skin === "sketch";

let typst = null, failed = false, queue = Promise.resolve();
function compiler() {
  if (!typst) typst = import(LIB).then(({ $typst, loadFonts }) => {
    $typst.setCompilerInitOptions({ beforeBuild: [loadFonts([HAND_FONT])], getModule: () => COMPILER });
    $typst.setRendererInitOptions({ getModule: () => RENDERER });
    return $typst;
  }).catch(e => { failed = true; throw e; });
  return typst;
}

// The formula as an SVG string, made safe and sized: { svg, w, h, down } in em. Cached per look.
const cache = new Map();
export function renderMath(src) {
  const key = (hand() ? "h" : "c") + src;
  if (!cache.has(key)) cache.set(key, compileOne(src, hand()).catch(e => { cache.delete(key); throw e; }));
  return cache.get(key);
}
function compileOne(src, handLook) {
  const display = isDisplay(src);
  const doc = [
    "#set page(width: auto, height: auto, margin: 0pt, fill: none)",
    '#set text(size: 11pt, top-edge: "bounds", bottom-edge: "bounds")',
    handLook ? '#show math.equation: set text(font: ("Patrick Hand", "New Computer Modern Math"))' : "",
    handLook ? '#show math.equation: it => { show regex("[A-Za-z]"): math.upright; it }' : "",
    // An invisible 100pt strut on the baseline: the baseline is then 100pt below the top of the page.
    display ? src : "#box(width: 0pt, height: 100pt)" + src,
  ].join("\n");
  // One compile at a time: the compiler is a single instance.
  const run = queue.then(async () => (await compiler()).svg({ mainContent: doc }));
  queue = run.catch(() => {});
  return run.then(svg => fit(svg, display));
}

// Strip the SVG to drawing only (no scripts, styles or HTML), draw it in the text colour, and crop it to its ink.
const probe = () => {
  let p = document.getElementById("mx-probe");
  if (!p) { p = document.createElement("div"); p.id = "mx-probe"; p.style.cssText = "position:absolute;left:-9999px;top:0;visibility:hidden"; document.body.append(p); }
  return p;
};
function fit(text, display) {
  // Parsed as HTML (Typst's SVG is not strict XML); a template's content never runs scripts.
  const tpl = document.createElement("template"); tpl.innerHTML = text;
  const svg = tpl.content.querySelector("svg");
  if (!svg) throw new Error("Typst gave no drawing");
  svg.querySelectorAll("script, style, foreignObject").forEach(x => x.remove());
  for (const el of [svg, ...svg.querySelectorAll("*")]) {
    if (el.namespaceURI !== "http://www.w3.org/2000/svg") { el.remove(); continue; }
    for (const a of [...el.attributes]) {
      if (/^on/i.test(a.name) || /href$/i.test(a.name) && !/^#/.test(a.value)) el.removeAttribute(a.name);
      else if ((a.name === "fill" || a.name === "stroke") && /^#0+$|^black$/i.test(a.value)) el.setAttribute(a.name, "currentColor");
    }
    if (el.getAttribute("style")) el.setAttribute("style", el.getAttribute("style").replace(/var\(--glyph_fill\)|#0+\b/g, "currentColor"));
  }
  svg.removeAttribute("class"); svg.removeAttribute("style");
  const host = probe(); host.replaceChildren(svg);
  const b = svg.getBBox(); host.replaceChildren();
  const pad = 0.6, x = b.x - pad, y = b.y - pad, w = b.width + 2 * pad, hgt = b.height + 2 * pad;
  svg.setAttribute("viewBox", `${x} ${y} ${w} ${hgt}`);
  svg.removeAttribute("width"); svg.removeAttribute("height");
  svg.setAttribute("aria-hidden", "true");
  // 11pt of Typst text = 1em here. `down` is how far the drawing reaches below the baseline (at 100pt).
  return { svg: svg.outerHTML, w: w / 11, h: hgt / 11, down: display ? 0 : (y + hgt - 100) / 11 };
}

// ---------- formulas in an editable field ----------

// A drawn formula: an uneditable tag that keeps its source in data-src.
function mathEl(src) {
  const el = document.createElement("span");
  el.className = "mx wait" + (isDisplay(src) ? " display" : "");
  el.contentEditable = "false";
  el.dataset.src = src;
  el.textContent = src;
  draw(el);
  return el;
}
function draw(el) {
  const src = el.dataset.src;
  el.title = "Click to edit the formula";
  renderMath(src).then(r => {
    if (el.dataset.src !== src) return;
    el.classList.remove("wait", "err");
    el.innerHTML = r.svg;
    const s = el.firstChild;
    s.style.width = r.w + "em"; s.style.height = r.h + "em"; s.style.verticalAlign = -r.down + "em";
  }).catch(e => {
    if (el.dataset.src !== src) return;
    el.classList.remove("wait"); el.classList.add("err");
    el.textContent = src;
    el.title = failed ? "The Typst compiler could not be loaded (no network?)" : "Typst: " + String(e && e.message || e).split("\n")[0];
  });
}

// Turn every "$…$" in the field's text into a drawn formula, except the source being edited and, with `skipCaret`,
// a formula the caret is still inside of. Returns true when something changed.
export function drawFormulas(field, skipCaret) {
  const sl = getSelection(), caretNode = sl.rangeCount && sl.isCollapsed ? sl.anchorNode : null, caretOff = sl.anchorOffset;
  const texts = [], w = document.createTreeWalker(field, NodeFilter.SHOW_TEXT, {
    acceptNode: n => n.parentElement.closest(".mx, .mx-src, .mention") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  while (w.nextNode()) texts.push(w.currentNode);
  let changed = false, caretAfter = null;
  for (const t of texts) {
    const s = t.data; MATH_RE.lastIndex = 0;
    const found = [...s.matchAll(MATH_RE)];
    if (!found.length) continue;
    const parts = []; let last = 0;
    for (const m of found) {
      const a = m.index, z = a + m[0].length;
      if (skipCaret && t === caretNode && caretOff > a && caretOff < z) continue;
      parts.push(s.slice(last, a), m[0]); last = z;
    }
    if (!parts.length) continue;
    parts.push(s.slice(last));
    const frag = document.createDocumentFragment(); let pos = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (i % 2) {
        const el = mathEl(p); frag.append(el);
        if (t === caretNode && caretOff === pos + p.length) caretAfter = el;
      } else if (p) frag.append(p);
      pos += p.length;
    }
    t.replaceWith(frag); changed = true;
  }
  if (caretAfter) {
    const r = document.createRange(), next = caretAfter.nextSibling;
    if (next && next.nodeType === 3) r.setStart(next, 0); else r.setStartAfter(caretAfter);
    r.collapse(true); sl.removeAllRanges(); sl.addRange(r);
  }
  return changed;
}

// Wire a contenteditable field: draw its formulas now and as they are typed; click a formula to edit its source.
export function mathField(field) {
  drawFormulas(field);
  // The stored text is the same before and after drawing (a formula is stored as its source), so no new input event.
  field.addEventListener("input", e => { if (!e.isComposing) drawFormulas(field, true); });
  field.addEventListener("click", e => {
    const el = e.target.closest(".mx");
    if (!el || !field.contains(el) || !field.isContentEditable) return;
    // The formula turns back into its source, with the caret before the closing "$".
    const box = document.createElement("span"); box.className = "mx-src"; box.textContent = el.dataset.src; el.replaceWith(box);
    const t = box.firstChild, r = document.createRange();
    r.setStart(t, Math.max(1, t.length - (isDisplay(t.data) ? 2 : 1))); r.collapse(true);
    const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r);
  });
  field.addEventListener("blur", () => closeSources(field));
}
// A source being edited is drawn again once the caret is outside it.
function closeSources(field, keep) {
  let changed = false;
  for (const s of field.querySelectorAll(".mx-src")) {
    if (keep && s.contains(keep)) continue;
    s.replaceWith(...s.childNodes); changed = true;
  }
  if (changed) { field.normalize(); drawFormulas(field); }
}
document.addEventListener("selectionchange", () => {
  const sl = getSelection(), n = sl.rangeCount ? sl.anchorNode : null;
  for (const s of document.querySelectorAll(".mx-src")) {
    const f = s.closest("[contenteditable=true]");
    if (f && !(n && s.contains(n))) closeSources(f, n);
  }
});

// Redraw every formula in the other look when the look changes.
new MutationObserver(() => document.querySelectorAll(".mx").forEach(el => { el.classList.add("wait"); draw(el); }))
  .observe(document.documentElement, { attributes: true, attributeFilter: ["data-skin"] });

// A wobble for the Sketch look, used by CSS as filter:url(#mx-wobble).
{
  const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg");
  s.setAttribute("width", "0"); s.setAttribute("height", "0"); s.setAttribute("aria-hidden", "true"); s.style.position = "absolute";
  s.innerHTML = '<filter id="mx-wobble" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="1.6" xChannelSelector="R" yChannelSelector="G"/></filter>';
  document.body.append(s);
}
