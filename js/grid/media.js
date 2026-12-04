// Photos and drawings on the claim grid.
//
// Drop a photo from the computer anywhere on the open section: between or beside cards it becomes a figure card of
// its own (`fig: "image"`); onto a claim card it goes inside that claim (the claim's `images`). Paste one the same way:
// while typing in a claim it goes into that claim, otherwise it gets a card at the end of the section. Photos then move
// by dragging: a photo inside a claim to another claim, or out between the cards to become a card again; a photo card
// (by its number or its picture) beside other cards, or onto a claim to go inside it. Clicking a photo shows it large.
// Photos and drawings are numbered together across the paper, F1, F2… (tables are T1, T2…).
//
// Memory: a photo is shrunk once, when it arrives, to at most 2000 px on its long side, and cards show a smaller copy
// (at most 800 px, `thumb`), so a page full of photos holds little. The full size is only drawn in the large view.
// The files themselves are kept outside the map (see storage/blobs.js); the map holds their ids.

import { h, toast } from "../ui/dom.js";
import { store, act, changed } from "../state/store.js";
import { uid, secById, figNo, allClaims } from "../state/model.js";
import { richField, richOf } from "../ui/richtext.js";
import { putBlob, blobUrl, urlNow } from "../storage/blobs.js";
import { drawArrows } from "./arrows.js";
import { dragAround, dropSpot, showSpot, hideSpot, placeCard, startDrag, dragState, photoOf } from "./drag.js";
import { openDrawing, importDrawing, isDrawingFile, hasScene, editorOf } from "./draw.js";

const MAX = 2000, THUMB = 800;

// Draw a bitmap at most `max` px on its long side; WebP where the browser writes it, else JPEG (PNG if `alpha`).
async function encode(bmp, max, alpha) {
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = Object.assign(document.createElement("canvas"), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  const g = cv.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(bmp, 0, 0, cv.width, cv.height);
  const as = (type, q) => new Promise(ok => cv.toBlob(ok, type, q));
  let b = await as("image/webp", 0.85);
  if (!b || b.type !== "image/webp") b = alpha ? await as("image/png") : await as("image/jpeg", 0.85);
  cv.width = cv.height = 0;   // let the browser drop the canvas memory now
  return b;
}
const size = file => new Promise(ok => {
  const u = URL.createObjectURL(file), im = new Image();
  im.onload = () => { ok({ w: im.naturalWidth, h: im.naturalHeight }); URL.revokeObjectURL(u); };
  im.onerror = () => { ok(null); URL.revokeObjectURL(u); };
  im.src = u;
});
// An image file -> { src, thumb?, w, h }, stored. SVG and GIF (it may move) are kept as they are.
export async function storePhoto(file) {
  if (/^image\/(svg\+xml|gif)$/.test(file.type)) {
    const d = await size(file); if (!d) throw new Error("not a picture");
    return { src: await putBlob(file), ...d };
  }
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const w = bmp.width, hh = bmp.height, alpha = file.type === "image/png";
  try {
    let big = Math.max(w, hh) > MAX ? await encode(bmp, MAX, alpha) : null;
    if (!big) { const re = await encode(bmp, MAX, alpha); big = re.size < file.size ? re : file; }
    const p = { src: await putBlob(big), w, h: hh };
    if (Math.max(w, hh) > THUMB * 1.3) p.thumb = await putBlob(await encode(bmp, THUMB, alpha));
    const k = Math.min(1, MAX / Math.max(w, hh)); p.w = Math.round(w * k); p.h = Math.round(hh * k);
    return p;
  } finally { bmp.close(); }
}

// An <img> of a stored file. The address is found once per file; until then the box keeps its size.
function img(id, attrs) {
  const el = h("img", { decoding: "async", loading: "lazy", draggable: "false", ...attrs });
  const u = urlNow(id);
  if (u) el.src = u; else blobUrl(id).then(x => { if (x) el.src = x; else el.classList.add("gone"); });
  return el;
}

// A photo's shown width: `o.dw` once resized, otherwise `def` (no wider than the picture itself).
const shownW = (o, def) => o.dw || (def && Math.min(def, o.w || def));
// A grip in a photo's bottom-right corner: drag it to make the photo larger or smaller, and the card grows or shrinks
// with it; the arrow keys do the same, and a double-click gives it back its usual size. The width is kept as `o.dw`.
// A photo or drawing card (`card`) can grow past its share of the row, up to the row's whole width: its neighbours make
// room, and the card follows the picture (see cardW).
function sizeGrip(o, wrap, label, card = false) {
  const pic = () => wrap.querySelector("img");
  const room = () => card && wrap.closest(".row") ? wrap.closest(".row").clientWidth - CARD_EDGE
    : (wrap.closest(".cbody") || wrap.parentElement).clientWidth;
  const fit = w => Math.round(Math.max(60, Math.min(room(), w)));
  const save = w => act(() => { if (w) o.dw = w; else delete o.dw; });
  const grip = h("span", { class: "pgrip", tabindex: "0", role: "slider", "aria-label": `Size of ${label}`, "aria-valuemin": "60",
    title: "Drag: resize · Double-click: usual size",
    ondblclick: e => { e.stopPropagation(); save(0); },
    onkeydown: e => {
      const d = { ArrowRight: 20, ArrowUp: 20, ArrowLeft: -20, ArrowDown: -20 }[e.key]; if (!d) return;
      e.preventDefault(); e.stopPropagation(); save(fit(pic().getBoundingClientRect().width + d));
    },
    onpointerdown: e => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      const x0 = e.clientX, w0 = pic().getBoundingClientRect().width; let w = w0, raf = 0, past = 0;
      wrap.classList.add("sizing"); document.body.style.userSelect = "none";
      const move = ev => { past = w0 + ev.clientX - x0 - room(); w = fit(w0 + ev.clientX - x0); pic().style.width = w + "px"; if (card) cardW(wrap.closest(".claim"), w); if (!raf) raf = requestAnimationFrame(() => { raf = 0; drawArrows(); }); };
      const up = () => {
        removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
        wrap.classList.remove("sizing"); document.body.style.userSelect = "";
        dragState.justDragged = true; setTimeout(() => { dragState.justDragged = false; }, 0);
        if (Math.abs(w - w0) >= 2) save(w);
        if (card && past > 8) toast("That is as wide as the section goes. ⤢ in its top-right corner shows it large.");
      };
      addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    } });
  grip.addEventListener("click", e => e.stopPropagation());
  return grip;
}
const sized = (el, w) => { if (w) el.style.width = w + "px"; return el; };
// A card's own width once its picture is resized: the picture plus the number column. Its neighbours share the rest.
const CARD_EDGE = 72;   // the card around its body: number column 34 + gap 10 + padding 2×12 + border 2×1, as drawn
const cardW = (el, w) => { if (el && w) { el.classList.add("grown"); el.style.setProperty("--cw", w + CARD_EDGE + "px"); } return el; };

// The large view of a photo: over the page; a click or Escape closes it (and the full-size picture is let go).
export function lightbox(p, label, drawing = false) {
  const close = () => { box.remove(); removeEventListener("keydown", key, true); };
  const key = e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } };
  const box = h("div", { class: "lightbox" + (drawing ? " drawing" : ""), role: "dialog", "aria-label": label, onclick: close },
    img(p.src, { alt: label, loading: "eager" }), p.caption && h("div", { class: "lbcap" }, p.caption));
  document.body.append(box); addEventListener("keydown", key, true);
}

const capField = (c, what, n) => richField({ id: "fcap-" + c.id, cls: "fcap", html: richOf(c, "captionHtml", "caption"), placeholder: "Caption",
  label: `Caption of ${what} ${n}`, snapKey: "fcap" + c.id,
  onchange: (html, txt) => { if (txt) { c.captionHtml = html; c.caption = txt; } else { delete c.captionHtml; delete c.caption; } changed(); } });

// A photo card or a drawing card.
export function mediaCard(sec, c, numButton, deleteCard, paint) {
  const n = figNo(store.S, c), what = c.fig === "draw" ? "Drawing" : "Photo";
  let pic;
  const pad = c.fig === "draw" && editorOf(c.id);
  if (pad) pic = pad;
  else if (c.fig === "draw") {
    pic = c.src
      ? h("button", { class: "fpic draw", title: "Click: edit the drawing here · Drag: move the card", "aria-label": `Edit drawing ${n}` },
          sized(img(c.src, { alt: c.caption || `Drawing ${n}`, width: c.w, height: c.h }), c.dw))
      : h("button", { class: "fpic draw empty", "aria-label": `Edit drawing ${n}` }, "Empty drawing: click to draw");
    if (c.dw && c.src) pic.classList.add("sized");
    pic.addEventListener("click", () => { if (!dragState.justDragged) openDrawing(c, { paint }); });
  } else {
    pic = h("button", { class: "fpic", title: "Click: show it large · Drag: move it, or onto a claim to put it inside", "aria-label": `Show photo ${n} large` },
      sized(img(c.thumb || c.src, { alt: c.caption || `Photo ${n}`, width: c.w, height: c.h }), c.dw));
    if (c.dw) pic.classList.add("sized");
    pic.addEventListener("click", () => { if (!dragState.justDragged) lightbox(c, `Photo ${n}`); });
  }
  if (!pad) pic.addEventListener("pointerdown", e => { if (!store.linkFor && e.button === 0) startDrag(e, sec, c, paint); });
  pic.querySelector("img")?.addEventListener("load", () => drawArrows(), { once: true });
  if (!pad && (c.fig !== "draw" || c.src)) {
    const wrap = h("div", { class: "fpicwrap" }, pic); wrap.append(sizeGrip(c, wrap, `${what.toLowerCase()} ${n}`, true));
    // A drawing opens for editing when clicked, so ⤢ shows it large: as big as the window, larger than any card.
    if (c.fig === "draw") wrap.append(h("button", { class: "penl", title: "Show it large", "aria-label": `Show drawing ${n} large`,
      onpointerdown: e => e.stopPropagation(), onclick: e => { e.stopPropagation(); lightbox(c, `Drawing ${n}`, true); } }, "⤢"));
    pic = wrap;
  }
  return cardW(h("article", { class: "claim figcard media" + (pad ? " editing" : ""), "data-cid": c.id,
      onmouseenter: () => drawArrows(c.id), onmouseleave: () => drawArrows() },
    numButton(sec, c, "F" + n, `${what}, figure ${n}`),
    h("div", { class: "cbody" }, pic, capField(c, what.toLowerCase(), n)),
    h("button", { class: "tbtn x", "aria-label": `Delete ${what.toLowerCase()}`, title: `Delete ${what.toLowerCase()}`,
      onclick: () => deleteCard(c, what + " deleted") }, "×")), !pad && c.dw);
}

// The photos inside a claim card, under its text: each as wide as it was made with its corner grip (else up to 300 px).
const CLAIM_W = 300;
export function photoStrip(sec, c) {
  if (!c.images?.length) return null;
  return h("div", { class: "cimgs" }, ...c.images.map((p, k) => {
    const label = p.caption || `Photo ${k + 1} of this claim`;
    const el = h("div", { class: "cimg" },
      h("button", { class: "cimgpic", title: "Click: show it large · Drag: to another place among these photos, to another claim, or out between the cards", "aria-label": `Show ${label} large`,
        onclick: () => { if (!dragState.justDragged) lightbox(p, label); },
        onpointerdown: e => { if (e.button === 0 && !store.linkFor) dragPhoto(e, el, sec, c, k); } },
        sized(img(p.thumb || p.src, { alt: label, width: p.w, height: p.h, onload: () => drawArrows() }), shownW(p, CLAIM_W))),
      h("button", { class: "cimgx", "aria-label": "Remove this photo", title: "Remove this photo", onclick: () => act(() => c.images.splice(k, 1)) }, "×"));
    el.append(sizeGrip(p, el, label));
    return el;
  }));
}

// Where among the claim's own photos a dragged one would go, if the pointer is over them: the index, else -1.
function placeAmong(strip, el, x, y) {
  const r = strip.getBoundingClientRect();
  if (x < r.left - 8 || x > r.right + 8 || y < r.top - 8 || y > r.bottom + 8) return -1;
  const others = [...strip.children].filter(n => n !== el && n.classList.contains("cimg"));
  const at = others.findIndex(n => { const q = n.getBoundingClientRect(); return y < q.top || (y <= q.bottom && x < q.left + q.width / 2); });
  return at < 0 ? others.length : at;
}

// A photo inside a claim, dragged: to another place among its photos, into another claim, or out to a card of its own.
function dragPhoto(e, el, sec, c, k) {
  const own = el.closest(".claim"), strip = el.parentElement;
  let x = e.clientX, y = e.clientY;
  const track = ev => { x = ev.clientX; y = ev.clientY; strip.classList.toggle("reorder", placeAmong(strip, el, x, y) >= 0); };
  addEventListener("pointermove", track);
  const stop = () => { removeEventListener("pointermove", track); strip.classList.remove("reorder"); };
  dragAround(e, el, { into: true, noInto: own, onCancel: stop,
    onDrop: spot => {
      stop();
      const at = placeAmong(strip, el, x, y);
      if (at >= 0) { if (at !== k) act(() => { const [p] = c.images.splice(k, 1); c.images.splice(at, 0, p); }); return; }
      if (!spot) return;
      act(() => {
        const [p] = c.images.splice(k, 1); if (!c.images.length) delete c.images;
        if (spot.into) { const t = allClaims(store.S).find(x => x.id === spot.into); if (t) (t.images ||= []).push(p); return; }
        placeCard(sec, { id: uid("f"), fig: "image", from: [], evidence: [], ...p }, spot);
      });
    } });
}

// ---------- files from outside: drop and paste ----------
const pictures = list => [...(list || [])].filter(f => f.type.startsWith("image/") || isDrawingFile(f));
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes("Files");

// Store the files and put them where they were dropped: into a claim, or as cards at `spot` (in order).
async function addFiles(files, sec, spot) {
  const into = spot?.into && sec.claims.find(x => x.id === spot.into);
  const photos = [], drawings = [];
  for (const f of files) ((await hasScene(f)) ? drawings : photos).push(f);
  if (photos.length) toast(photos.length > 1 ? `Adding ${photos.length} photos…` : "Adding the photo…");
  const done = [];
  for (const f of photos) { try { done.push(await storePhoto(f)); } catch (e) { toast(`Could not read ${f.name || "that picture"}`); } }
  if (done.length) {
    if (!secById(store.S, sec.id)) return;
    act(() => {
      if (into) { (into.images ||= []).push(...done); return; }
      let prev = null;
      for (const p of done) {
        const card = { id: uid("f"), fig: "image", from: [], evidence: [], ...p };
        // The first goes where it was dropped, the rest right after it, on the same line.
        if (!prev) placeCard(sec, card, spot && !spot.into ? spot : null);
        else { sec.claims.splice(sec.claims.indexOf(prev) + 1, 0, card); card.row = prev.row; }
        prev = card;
      }
    });
    document.querySelector(".toast")?.remove();
  }
  for (const f of drawings) await importDrawing(f, sec, spot && !spot.into ? spot : null);
}

let overBox = null;
addEventListener("dragover", e => {
  if (!hasFiles(e)) return;
  const box = document.getElementById("claims"), sec = store.S && secById(store.S, store.sel);
  if (!box || !sec || e.target.closest?.(".drawpad")) return;
  e.preventDefault(); e.dataTransfer.dropEffect = "copy";
  overBox = box;
  // Anywhere over the section counts; outside the grid it means "at the end".
  showSpot(box, dropSpot(box, e.clientX, e.clientY, { into: true }));
});
addEventListener("dragleave", e => { if (overBox && !e.relatedTarget) { hideSpot(overBox); overBox = null; } });
addEventListener("drop", e => {
  if (!hasFiles(e)) return;
  const box = document.getElementById("claims"), sec = store.S && secById(store.S, store.sel);
  if (overBox) hideSpot(overBox); overBox = null;
  if (!box || !sec || e.target.closest?.(".drawpad")) return;
  e.preventDefault();
  const files = pictures(e.dataTransfer.files);
  if (!files.length) { toast("Only pictures and Excalidraw drawings can be dropped here"); return; }
  addFiles(files, sec, dropSpot(box, e.clientX, e.clientY, { into: true }));
});

// A pasted picture: into the claim being typed in, otherwise a card at the end of the open section.
addEventListener("paste", e => {
  const files = pictures(e.clipboardData?.files);
  const sec = store.S && secById(store.S, store.sel);
  if (!files.length || !sec || document.activeElement?.closest?.(".drawpad")) return;
  const card = document.activeElement?.closest?.(".claim");
  e.preventDefault(); e.stopPropagation();
  addFiles(files, sec, card && !card.matches(".figcard,.subblock") ? { into: card.dataset.cid } : null);
}, true);

// "+ Figure" → Photo: choose files.
export function pickPhotos(sec) {
  const inp = Object.assign(document.createElement("input"), { type: "file", accept: "image/*,.excalidraw", multiple: true });
  inp.addEventListener("change", () => { const f = pictures(inp.files); if (f.length) addFiles(f, sec, null); });
  inp.click();
}
