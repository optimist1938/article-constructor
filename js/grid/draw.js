// Drawings: a figure card with `fig: "draw"` holds an Excalidraw drawing. The card shows a picture of it (an SVG,
// `src`); clicking the picture opens Excalidraw right there in the card, and "Done" puts the new picture on the card. The drawing itself is kept as Excalidraw's own file (`scene`), so it opens again exactly as it was and can be
// saved from Excalidraw's menu as an .excalidraw file. An .excalidraw file (or a .excalidraw.png / .excalidraw.svg)
// dropped on the page, or opened from Excalidraw's menu, becomes a drawing too, and so does a PNG or SVG exported from
// Excalidraw with "Embed scene".
//
// Memory: Excalidraw (about 2 MB of code) loads only when a drawing is first opened or imported, never with the page,
// and its editor is taken down when it closes; the cards only ever show the small SVG picture.
//
// Where Excalidraw comes from can be changed by setting window.AC_EXCALIDRAW before the app starts (the claude.ai copy
// serves its own copy); by default it is esm.sh, with one React shared by all of it.

import { h, toast } from "../ui/dom.js";
import { act, store } from "../state/store.js";
import { uid, allClaims } from "../state/model.js";
import { putBlob, getBlob } from "../storage/blobs.js";
import { placeCard } from "./drag.js";

const V = "0.18.0", R = "19.1.0", DEPS = `deps=react@${R},react-dom@${R}`;
const EX = Object.assign({
  react: `https://esm.sh/react@${R}`,
  dom: `https://esm.sh/react-dom@${R}/client?${DEPS}`,
  lib: `https://esm.sh/@excalidraw/excalidraw@${V}?bundle&${DEPS}`,
  css: `https://esm.sh/@excalidraw/excalidraw@${V}/dist/prod/index.css`,
  assets: `https://esm.sh/@excalidraw/excalidraw@${V}/dist/prod/`,
}, window.AC_EXCALIDRAW || {});

let libp = null;
export function loadExcalidraw() {
  if (!libp) {
    window.EXCALIDRAW_ASSET_PATH = EX.assets;
    if (!document.querySelector("link[data-excalidraw]")) document.head.append(h("link", { rel: "stylesheet", href: EX.css, "data-excalidraw": "" }));
    libp = Promise.all([import(EX.react), import(EX.dom), import(EX.lib)])
      .then(([React, Dom, Ex]) => ({ React, Dom, Ex }))
      .catch(e => { libp = null; throw e; });
  }
  return libp;
}

const dark = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
};

// Elements -> { svg: Blob, w, h }: the card's picture, on a clear background, fonts included.
async function picture(Ex, elements, appState, files) {
  const svg = await Ex.exportToSvg({ elements, files, appState: { ...appState, exportBackground: false, exportWithDarkMode: false, exportPadding: 12 } });
  const w = Math.round(parseFloat(svg.getAttribute("width")) || 0), hh = Math.round(parseFloat(svg.getAttribute("height")) || 0);
  return { blob: new Blob([svg.outerHTML], { type: "image/svg+xml" }), w, h: hh };
}
// Store a drawing: its scene and its picture. Returns the fields for the card.
async function store2(Ex, elements, appState, files) {
  const json = Ex.serializeAsJSON(elements, appState, files, "local");
  const pic = await picture(Ex, elements, appState, files);
  const [scene, src] = await Promise.all([putBlob(new Blob([json], { type: "application/json" })), putBlob(pic.blob)]);
  return { scene, src, w: pic.w, h: pic.h };
}

// A new, empty drawing card at the end of `sec`, opened at once.
export async function newDrawing(sec, paint) {
  if (open) await finish(open);
  const c = { id: uid("d"), fig: "draw", from: [], evidence: [], row: sec.claims.length ? sec.claims.at(-1).row + 1 : 0 };
  act(() => sec.claims.push(c));
  openDrawing(c, { fresh: true, paint });
}

// An Excalidraw file (from a drop) -> a drawing card at `spot` in `sec`.
export async function importDrawing(file, sec, spot) {
  try {
    const { Ex } = await loadExcalidraw();
    const d = await Ex.loadFromBlob(file, null, null);
    const els = d.elements.filter(x => !x.isDeleted);
    if (!els.length) { toast("That drawing is empty"); return; }
    const f = await store2(Ex, els, d.appState, d.files);
    act(() => placeCard(sec, { id: uid("d"), fig: "draw", from: [], evidence: [], ...f }, spot));
  } catch (e) { toast("Could not open that drawing: " + (e.message || e)); }
}
export const isDrawingFile = f => /\.excalidraw(\.json|\.png|\.svg)?$/i.test(f.name) || f.type === "application/vnd.excalidraw+json";

// Edit a drawing card's drawing right in its card: the card widens to the full width of the section and holds
// Excalidraw, with its toolbar; "Done" (or Ctrl/Cmd+Enter) puts the new picture on the card. One drawing is open at a
// time: opening another, leaving the section or deleting the card saves and closes the open one first.
// `fresh`: a new card, removed again if left empty. `paint`: redraws the section.
let open = null;
// The editor of card `id`, if it is the one open: the card shows it in place of its picture (see media.js).
export const drawingIsOpen = () => !!open;
export const editorOf = id => (open && open.cid === id ? open.pad : null);
// After the section is redrawn: an editor no longer on the page (another section, the card deleted) is saved and closed.
export function drawingPainted() { if (open && !open.pad.isConnected) finish(open); }

export async function openDrawing(c, { fresh = false, paint } = {}) {
  if (open) { if (open.cid === c.id) return; await finish(open); }
  const pad = h("div", { class: "drawpad", role: "group", "aria-label": "Drawing editor" }, h("div", { class: "drawwait" }, "Opening the drawing editor…"));
  const me = open = { cid: c.id, pad, paint, fresh, api: null, root: null, before: "" };
  paint?.();
  requestAnimationFrame(() => pad.scrollIntoView({ block: "center", behavior: "smooth" }));
  let lib;
  try { lib = await loadExcalidraw(); }
  catch (e) { close(me); toast("The drawing editor could not load. Check the connection and try again."); return; }
  if (open !== me) return;
  const { React, Dom, Ex } = me.lib = lib;
  let initial = null;
  if (c.scene) {
    const b = await getBlob(c.scene);
    if (b) { me.before = await b.text(); initial = await Ex.loadFromBlob(b, null, null).catch(() => null); }
  }
  if (open !== me) return;
  // Escape belongs to Excalidraw (it deselects); Done, or Ctrl/Cmd+Enter, closes.
  pad.addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); finish(me); } }, true);
  pad.replaceChildren();
  me.root = Dom.createRoot(pad);
  me.root.render(React.createElement(Ex.Excalidraw, {
    excalidrawAPI: a => { me.api = a; },
    initialData: initial ? { elements: initial.elements, appState: { ...initial.appState, collaborators: new Map() }, files: initial.files, scrollToContent: true } : null,
    theme: dark() ? "dark" : "light",
    autoFocus: true,
    UIOptions: { canvasActions: { saveToActiveFile: false, toggleTheme: false } },
    renderTopRightUI: () => React.createElement("button", { className: "drawdone", onClick: () => finish(me), title: "Put the drawing on the card (Ctrl+Enter)" }, "Done"),
  }));
}

// Excalidraw works out where the pointer is from where its box was; the page scrolling moves the box.
let tick = 0;
addEventListener("scroll", () => { if (open?.api && !tick) tick = requestAnimationFrame(() => { tick = 0; open?.api?.refresh(); }); }, { capture: true, passive: true });

function close(me) {
  try { me.root?.unmount(); } catch (e) {}
  me.root = null; me.api = null; me.pad.remove();
  if (open === me) open = null;
}
// Save the drawing to its card and take the editor down (its memory goes with it).
function finish(me) {
  if (me.closing) return me.closing;
  return me.closing = (async () => {
    const api = me.api, Ex = me.lib?.Ex;
    const els = api ? api.getSceneElements() : null, st = api?.getAppState(), files = api?.getFiles();
    close(me);
    const c = allClaims(store.S).find(x => x.id === me.cid), sec = c && store.S.sections.find(x => x.claims.includes(c));
    if (c && sec && els) {
      if (!els.length) {
        if (me.fresh || !c.scene) act(() => sec.claims.splice(sec.claims.indexOf(c), 1));
        else toast("The drawing is empty; the card keeps its last picture. Delete the card with ×.");
      } else {
        const json = Ex.serializeAsJSON(els, st, files, "local");
        if (json !== me.before) { const f = await store2(Ex, els, st, files); act(() => Object.assign(c, f)); return; }
      }
    }
    me.paint?.();
  })();
}

// A picture that carries an Excalidraw drawing inside it (exported with "Embed scene"), or an .excalidraw file.
const SCENE = "application/vnd.excalidraw+json";
export async function hasScene(f) {
  if (isDrawingFile(f)) return true;
  try {
    if (f.type === "image/svg+xml") return (await f.text()).includes("payload-type:" + SCENE);
    if (f.type === "image/png" && f.size < 4e7) return new TextDecoder("latin1").decode(await f.arrayBuffer()).includes(SCENE);
  } catch (e) {}
  return false;
}
