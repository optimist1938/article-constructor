// Rich text fields (thesis, section point, claim text) and the formatting toolbar shown over a selection.
// Stored as a small, cleaned HTML subset: <b> <i> <u> <s> <br>, <span class="tc-* hc-*"> (text colour, highlight) and
// <span class="mention" data-src data-title> (a paper mentioned with "@").
// The plain text is stored next to it (`text`, `thesis`, `purpose`) for the section list, the Gaps list and search.

import { h } from "./dom.js";
import { snapshot, endTyping } from "../state/store.js";
import { mathField } from "./math.js";
import { mentionInput } from "../refs/suggest.js";

const TC = { ink: "#010203", red: "#e03131", orange: "#e8590c", green: "#2f9e44", blue: "#1971c2", violet: "#7048e8" };
const HC = { yellow: "#ffec99", green: "#b2f2bb", pink: "#ffc9c9", blue: "#a5d8ff" };

export const esc = x => String(x).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
export const plainToRich = x => esc(x || "").replace(/\n/g, "<br>");
// The rich HTML of a field: the stored HTML (`o[hk]`) if any, else the plain text (`o[tk]`) escaped.
export const richOf = (o, hk, tk) => o[hk] != null ? o[hk] : plainToRich(o[tk]);

const normColor = v => { const d = document.createElement("i"); d.style.color = v; return d.style.color; };
const colorMaps = {};
function colorName(v, map) {
  const key = map === TC ? "tc" : "hc";
  if (!colorMaps[key]) { colorMaps[key] = {}; for (const [k, x] of Object.entries(map)) colorMaps[key][normColor(x)] = k; }
  return v ? colorMaps[key][normColor(v)] || "" : "";
}

// Turn whatever the browser put in a contenteditable field into the stored HTML subset.
export function cleanRich(root) {
  const out = [];
  const walk = n => {
    for (const k of n.childNodes) {
      if (k.nodeType === 3) { out.push(esc(k.nodeValue)); continue; }
      if (k.nodeType !== 1) continue;
      const tag = k.tagName;
      if (tag === "BR") { out.push("<br>"); continue; }
      if (k.classList.contains("mx")) { out.push(esc(k.dataset.src)); continue; }   // a drawn formula: its "$…$" source
      if (k.classList.contains("mention") && k.dataset.src) {   // a paper mention: the paper's id and the name shown
        const name = k.textContent.replace(/[\s\u00a0]+/g, " ").replace(/@/g, "").trim();
        if (name) out.push(`<span class="mention" data-src="${esc(k.dataset.src)}"${k.dataset.title ? ` data-title="${esc(k.dataset.title)}"` : ""}>${esc(name)}</span>`);
        continue;
      }
      if (tag === "DIV" || tag === "P") { if (out.length && out.at(-1) !== "<br>") out.push("<br>"); walk(k); continue; }
      const tags = [], cls = [...k.classList].filter(c => /^(tc|hc)-[a-z]+$/.test(c));
      const w = { B: "b", STRONG: "b", I: "i", EM: "i", U: "u", S: "s", STRIKE: "s", DEL: "s" }[tag]; if (w) tags.push(w);
      const st = k.style;
      if (st && (st.fontWeight === "bold" || +st.fontWeight >= 600)) tags.push("b");
      if (st && st.fontStyle === "italic") tags.push("i");
      const tc = colorName(k.getAttribute("color") || (st && st.color), TC); if (tc) cls.push("tc-" + tc);
      const hc = colorName(st && st.backgroundColor, HC); if (hc) cls.push("hc-" + hc);
      const open = tags.map(x => `<${x}>`).join("") + (cls.length ? `<span class="${cls.join(" ")}">` : "");
      const close = (cls.length ? "</span>" : "") + tags.reverse().map(x => `</${x}>`).join("");
      out.push(open); walk(k); out.push(close);
    }
  };
  walk(root);
  return out.join("").replace(/(<br>)+$/, "");
}

// Stored HTML -> Markdown-ish plain text (for the outline export).
export function richMd(html) {
  const d = document.createElement("div");
  d.innerHTML = html.replace(/<\/?b>/g, "**").replace(/<\/?i>/g, "*").replace(/<\/?s>/g, "~~").replace(/<br>/g, "\n");
  return d.textContent;
}

// A rich text field. `snapKey` names the undo step that typing in it makes; onchange(html, plainText) gets each edit.
export function richField({ id, cls, html, placeholder, label, snapKey, onchange }) {
  const el = h("div", { class: cls + " rich", id, contenteditable: "true", role: "textbox", "aria-multiline": "true",
    "aria-label": label, "data-ph": placeholder || "",
    onfocus: () => endTyping(),
    oninput: () => {
      if (!el.textContent && el.innerHTML) el.innerHTML = "";
      snapshot(snapKey);
      const html = cleanRich(el);
      onchange(html, richPlain(html));
    },
    onbeforeinput: e => { if (e.inputType === "insertText" && e.data && leaveColour(el, e.data)) e.preventDefault(); },
    onkeydown: e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); document.execCommand("insertLineBreak"); } },
    onpaste: e => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); } });
  el.innerHTML = html;
  mathField(el);
  // "@" mentions a paper, as in comments: the tag keeps the paper's id (and title, for the hover label).
  mentionInput(el, ref => h("span", { class: "mention", "data-src": ref.src, "data-title": ref.meta && ref.meta.title || null }, ref.at));
  return el;
}
// Stored HTML -> its plain text (formulas as their "$…$" source).
export function richPlain(html) {
  const d = document.createElement("div");
  d.innerHTML = html.replace(/<br>/g, "\n");
  return d.textContent.replace(/\n+$/, "");
}

// Does this element carry a text colour (kind "tc") or highlight ("hc"), the named one or any?
function hasColour(el, kind, name) {
  if (el.nodeType !== 1) return false;
  const got = [...el.classList].map(c => /^(tc|hc)-([a-z]+)$/.exec(c)).filter(m => m && m[1] === kind).map(m => m[2]);
  if (kind === "tc") got.push(colorName(el.getAttribute("color") || el.style.color, TC));
  else got.push(colorName(el.style.backgroundColor, HC));
  return got.some(g => g && (name ? g === name : g !== "ink"));
}
const coloured = el => hasColour(el, "tc") || hasColour(el, "hc");

// Typing right after coloured text starts plain text: a colour covers only the text it was given.
// Returns true when it put the text in itself (outside the colour), so the browser must not.
function leaveColour(field, text) {
  const sl = getSelection();
  if (!sl.rangeCount || !sl.isCollapsed) return false;
  let node = sl.anchorNode, off = sl.anchorOffset;
  if (!field.contains(node)) return false;
  if (node.nodeType === 1) {                       // caret between children: look at the child before it
    if (!off) return false;
    node = node.childNodes[off - 1];
  } else if (off < node.length) return false;      // caret inside the text, not at its end
  // The caret is at the end of `node`; climb while it is also at the end of each parent, keeping the outermost colour.
  let outer = coloured(node) ? node : null;
  for (let n = node; n.parentNode !== field && n.parentNode.lastChild === n; n = n.parentNode)
    if (coloured(n.parentNode)) outer = n.parentNode;
  if (!outer) return false;
  let t = outer.nextSibling;
  if (t && t.nodeType === 3) t.insertData(0, text);
  else { t = document.createTextNode(text); outer.after(t); }
  sl.collapse(t, text.length);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

// Take one colour off the selected text only: a coloured span that reaches past the selection is split there,
// so the text before and after keeps its colour.
function uncolour(kind, name) {
  const sl = getSelection(); if (!sl.rangeCount || sl.isCollapsed) return;
  const rg = sl.getRangeAt(0);
  const c = rg.commonAncestorContainer, field = (c.nodeType === 1 ? c : c.parentElement).closest(".rich");
  if (!field) return;
  for (let n = c.nodeType === 1 ? c : c.parentElement; n && n !== field; n = n.parentElement) {
    if (!hasColour(n, kind, name)) continue;
    const cut = (from, to, place) => {
      const r = document.createRange(); r.setStart(...from); r.setEnd(...to);
      const frag = r.extractContents();
      if (!frag.textContent) return;
      const part = n.cloneNode(false); part.append(frag); n[place](part);
    };
    cut([n, 0], [rg.startContainer, rg.startOffset], "before");
    cut([rg.endContainer, rg.endOffset], [n, n.childNodes.length], "after");
  }
  // Remember the selection by its text nodes, which survive unwrapping.
  const texts = [], w = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) if (rg.intersectsNode(w.currentNode)) texts.push(w.currentNode);
  const a = texts[0], z = texts.at(-1);
  const ao = a === rg.startContainer ? rg.startOffset : 0, zo = z === rg.endContainer ? rg.endOffset : z?.length;
  for (const el of [...field.querySelectorAll("*")].filter(el => rg.intersectsNode(el) && hasColour(el, kind, name))) {
    el.classList.remove(kind + "-" + name);
    if (kind === "tc") { el.removeAttribute("color"); el.style.color = ""; } else el.style.backgroundColor = "";
    if (!el.getAttribute("style")) el.removeAttribute("style");
    if (!el.classList.length) el.removeAttribute("class");
    if ((el.tagName === "SPAN" || el.tagName === "FONT") && !el.attributes.length) el.replaceWith(...el.childNodes);
  }
  if (a) { const r = document.createRange(); r.setStart(a, ao); r.setEnd(z, zo); sl.removeAllRanges(); sl.addRange(r); }
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

// A plain one-line or multi-line field with the same undo behaviour. Textareas grow with their text.
export function plainField(tag, { snapKey, oninput, ...attrs }) {
  const el = h(tag, { ...attrs, onfocus: () => endTyping(), oninput: e => { snapshot(snapKey); oninput(e); autosize(el); } });
  if (tag === "textarea") requestAnimationFrame(() => autosize(el));
  return el;
}
// Grow a textarea to fit its text, for browsers without CSS `field-sizing: content`.
export function autosize(t) {
  if (t.tagName !== "TEXTAREA" || (CSS.supports && CSS.supports("field-sizing", "content"))) return;
  t.style.height = "auto"; t.style.height = t.scrollHeight + "px";
}

// ---------- the toolbar over a selection ----------
const fmtBar = h("div", { class: "fmtbar", role: "toolbar", "aria-label": "Format text", hidden: true });
{
  const btn = (label, title, run, extra = {}) => h("button", { type: "button", title, "aria-label": title, ...extra,
    onmousedown: e => e.preventDefault(),
    onclick: e => { document.execCommand("styleWithCSS", false, false); run(e.currentTarget); placeBar(); } }, label);
  const sep = () => h("span", { class: "sep" });
  fmtBar.append(
    btn(h("b", {}, "B"), "Bold (⌘B)", () => document.execCommand("bold"), { "data-cmd": "bold" }),
    btn(h("i", { style: "font-style:italic!important" }, "I"), "Italic (⌘I)", () => document.execCommand("italic"), { "data-cmd": "italic" }),
    btn(h("u", {}, "U"), "Underline (⌘U)", () => document.execCommand("underline"), { "data-cmd": "underline" }),
    btn(h("s", {}, "S"), "Strikethrough", () => document.execCommand("strikeThrough"), { "data-cmd": "strikeThrough" }),
    sep(),
    ...Object.keys(TC).map(k => btn(h("span", { class: "tcol", style: `color:var(${k === "ink" ? "--ink" : "--t-" + k})` }, "A"),
      k === "ink" ? "Default text colour" : k[0].toUpperCase() + k.slice(1) + " text", b => b.getAttribute("aria-pressed") === "true" ? uncolour("tc", k) : document.execCommand("foreColor", false, TC[k]), { "data-tc": k })),
    sep(),
    ...Object.keys(HC).map(k => btn(h("span", { class: "sw", style: `background:var(--h-${k})` }),
      k[0].toUpperCase() + k.slice(1) + " highlight", b => b.getAttribute("aria-pressed") === "true" ? uncolour("hc", k) : document.execCommand("backColor", false, HC[k]), { "data-hc": k })),
    sep(),
    btn("⌫", "Clear formatting", () => {
      document.execCommand("removeFormat");
      const sl = getSelection(); if (!sl.rangeCount) return;
      const rg = sl.getRangeAt(0), field = (rg.commonAncestorContainer.nodeType === 1 ? rg.commonAncestorContainer : rg.commonAncestorContainer.parentElement).closest(".rich");
      if (!field) return;
      const spans = [...field.querySelectorAll("span, font")].filter(sp => rg.intersectsNode(sp) && !sp.closest(".mention, .mx"));
      if (!spans.length) return;
      const first = rg.startContainer, so = rg.startOffset, last = rg.endContainer, eo = rg.endOffset;
      for (const sp of spans) sp.replaceWith(...sp.childNodes);
      try { const r2 = document.createRange(); r2.setStart(first, so); r2.setEnd(last, eo); sl.removeAllRanges(); sl.addRange(r2); } catch (e) {}
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }));
  document.body.append(fmtBar);
}
// The text colour and highlight where the selection starts, by name; "" for the default ink colour and for no highlight.
// Read from the field's own markup: stored classes (tc-*, hc-*) or what the browser just added (font color, inline style).
function colorsAt(rg, field) {
  let node = rg.startContainer;
  if (node.nodeType === 3 && rg.startOffset === node.length) {
    const w = document.createTreeWalker(field, NodeFilter.SHOW_TEXT); w.currentNode = node;
    const next = w.nextNode(); if (next && rg.intersectsNode(next)) node = next;
  } else if (node.nodeType === 1 && node.childNodes[rg.startOffset]) node = node.childNodes[rg.startOffset];
  let tc = "", hc = "";
  for (let el = node.nodeType === 1 ? node : node.parentElement; el && el !== field && field.contains(el); el = el.parentElement) {
    for (const c of el.classList) { const m = /^(tc|hc)-([a-z]+)$/.exec(c); if (m && m[1] === "tc" && !tc) tc = m[2]; if (m && m[1] === "hc" && !hc) hc = m[2]; }
    if (!tc) tc = colorName(el.getAttribute("color") || el.style.color, TC);
    if (!hc) hc = colorName(el.style.backgroundColor, HC);
  }
  return { tc: tc === "ink" ? "" : tc, hc };
}
function placeBar() {
  const sl = getSelection();
  const field = sl.rangeCount && !sl.isCollapsed && sl.anchorNode && (sl.anchorNode.nodeType === 1 ? sl.anchorNode : sl.anchorNode.parentElement)?.closest(".rich");
  if (!field || !field.contains(sl.focusNode)) { fmtBar.hidden = true; return; }
  fmtBar.hidden = false;
  fmtBar.querySelectorAll("[data-cmd]").forEach(b => b.setAttribute("aria-pressed", String(document.queryCommandState(b.dataset.cmd))));
  // Only a colour that was chosen shows as pressed: nothing for the default ink colour or no highlight.
  const { tc, hc } = colorsAt(sl.getRangeAt(0), field);
  fmtBar.querySelectorAll("[data-tc]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.tc === tc)));
  fmtBar.querySelectorAll("[data-hc]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.hc === hc)));
  const r = sl.getRangeAt(0).getBoundingClientRect(), bw = fmtBar.offsetWidth, bh = fmtBar.offsetHeight;
  const touch = matchMedia("(pointer: coarse)").matches;   // phones show their own menu above the selection
  let top = touch ? r.bottom + 10 : r.top - bh - 8;
  if (top < 8) top = r.bottom + 8;
  if (top + bh > innerHeight - 8) top = Math.max(8, r.top - bh - 8);
  fmtBar.style.top = top + "px";
  fmtBar.style.left = Math.max(8, Math.min(innerWidth - bw - 8, r.left + r.width / 2 - bw / 2)) + "px";
}
document.addEventListener("selectionchange", placeBar);
addEventListener("scroll", () => { if (!fmtBar.hidden) placeBar(); }, true);
addEventListener("resize", () => { if (!fmtBar.hidden) placeBar(); });
