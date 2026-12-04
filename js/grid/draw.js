// Drawings: a figure card with `fig: "draw"` holds an Excalidraw drawing. The card shows a picture of it (an SVG,
// `src`); clicking the picture opens the drawing in Excalidraw over the page, and "Done" puts the new picture on the
// card. The drawing itself is kept as Excalidraw's own file (`scene`), so it opens again exactly as it was and can be
// saved from Excalidraw's menu as an .excalidraw file. An .excalidraw file (or a .excalidraw.png / .excalidraw.svg)
// dropped on the page, or opened from Excalidraw's menu, becomes a drawing too.
//
// Memory: Excalidraw (about 2 MB of code) loads only when a drawing is first opened or imported, never with the page,
// and its editor is taken down when it closes; the cards only ever show the small SVG picture.
//
// Where Excalidraw comes from can be changed by setting window.AC_EXCALIDRAW before the app starts (the claude.ai copy
// serves its own copy); by default it is esm.sh, with one React shared by all of it.

import { h, toast } from "../ui/dom.js";
import { act, store } from "../state/store.js";
import { uid } from "../state/model.js";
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
export function newDrawing(sec) {
  const c = { id: uid("d"), fig: "draw", from: [], evidence: [], row: sec.claims.length ? sec.claims.at(-1).row + 1 : 0 };
  act(() => sec.claims.push(c));
  openDrawing(c, { fresh: true });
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

// Open a drawing card's drawing in Excalidraw over the page. `fresh`: a new card, removed again if left empty.
let open = null;
export async function openDrawing(c, { fresh = false } = {}) {
  if (open) return;
  const pad = h("div", { class: "drawpad", role: "dialog", "aria-label": "Drawing" }, h("div", { class: "drawwait" }, "Opening the drawing editor…"));
  document.body.append(pad); document.body.classList.add("drawing");
  open = { pad };
  let lib;
  try { lib = await loadExcalidraw(); }
  catch (e) { close(); toast("The drawing editor could not load. Check the connection and try again."); return; }
  const { React, Dom, Ex } = lib;
  let initial = null, before = "";
  if (c.scene) {
    const b = await getBlob(c.scene);
    if (b) { initial = await Ex.loadFromBlob(b, null, null).catch(() => null); before = b ? await b.text() : ""; }
  }
  let api = null, busy = false;
  const done = async () => {
    if (busy || !api) return; busy = true;
    const els = api.getSceneElements(), st = api.getAppState(), files = api.getFiles();
    const sec = store.S.sections.find(x => x.claims.includes(c));
    if (!els.length) {
      if (sec && (fresh || !c.scene)) act(() => sec.claims.splice(sec.claims.indexOf(c), 1));
      else if (sec && c.scene) toast("The drawing is empty; the card keeps its last picture. Delete the card with ×.");
      return close();
    }
    const json = Ex.serializeAsJSON(els, st, files, "local");
    if (json !== before) {
      const f = await store2(Ex, els, st, files);
      if (sec) act(() => Object.assign(c, f));
    }
    close();
  };
  function close() {
    open?.root?.unmount();
    open?.pad.remove(); document.body.classList.remove("drawing");
    removeEventListener("keydown", esc, true);
    open = null;
  }
  // Escape belongs to Excalidraw (it deselects); Done, or Ctrl/Cmd+Enter, closes.
  const esc = e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); done(); } };
  addEventListener("keydown", esc, true);
  pad.replaceChildren();
  open.root = Dom.createRoot(pad);
  open.root.render(React.createElement(Ex.Excalidraw, {
    excalidrawAPI: a => { api = a; },
    initialData: initial ? { elements: initial.elements, appState: { ...initial.appState, collaborators: new Map() }, files: initial.files, scrollToContent: true } : null,
    theme: dark() ? "dark" : "light",
    autoFocus: true,
    UIOptions: { canvasActions: { saveToActiveFile: false, toggleTheme: false } },
    renderTopRightUI: () => React.createElement("button", { className: "drawdone", onClick: done, title: "Back to the map (Ctrl+Enter)" }, "Done"),
  }));
}
