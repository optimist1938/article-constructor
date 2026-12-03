// The page shell (header, toolbar, three panes) and the functions that repaint it.
// Toolbar actions (maps, files, settings) live in main.js and are passed in to buildShell.

import { h, reducedMotion } from "./dom.js";
import { store, act, changed, undo, redo, canUndo, canRedo } from "../state/store.js";
import { MODES } from "../state/model.js";
import { richField, richOf, plainField, autosize } from "./richtext.js";
import { paintSpectrum, paintDial, paintRail, paintQueue } from "./panels.js";
import { paintMain } from "../grid/sheet.js";
import { drawArrows } from "../grid/arrows.js";
import { getPref, setPref } from "../storage/local.js";

export { paintSpectrum, paintDial, paintRail, paintQueue };
export const els = {};

// ---------- look: Clean / Sketch (remembered per browser) ----------
const getSkin = () => getPref("skin", "sketch");
function setSkin(k) {
  document.documentElement.dataset.skin = k; setPref("skin", k);
  document.querySelectorAll(".skin button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.k === k)));
  requestAnimationFrame(() => drawArrows());
}
document.documentElement.dataset.skin = getSkin();
const skinSwitch = () => h("div", { class: "skin", role: "group", "aria-label": "Look" },
  ...[["clean", "Clean"], ["sketch", "Sketch"]].map(([k, label]) =>
    h("button", { "data-k": k, "aria-pressed": String(getSkin() === k), onclick: () => setSkin(k) }, label)));

// `actions`: { maps, newMap, importFile, exportFile, openUrl, outline, settings } from main.js.
export function buildShell(app, actions) {
  const titleIn = plainField("textarea", { class: "ptitle", id: "ptitle", rows: 1, "aria-label": "Title", snapKey: "title",
    oninput: e => { store.S.title = e.target.value; changed(); } });
  const thesisIn = richField({ id: "thesis", cls: "thesis", html: "", label: "Thesis", placeholder: "Thesis: the one thing the paper argues",
    snapKey: "thesis", onchange: (html, txt) => { store.S.thesisHtml = html; store.S.thesis = txt; changed(); } });
  const modeSel = h("select", { id: "mode", "aria-label": "What this map is", title: "What this map is for: the statuses mean how far you are (planning) or how well the paper supports each claim (reading, review)",
    onchange: e => act(() => { store.S.mode = e.target.value; }) },
    ...Object.entries(MODES).map(([k, v]) => h("option", { value: k }, v)));
  const btn = (label, title, fn, id) => h("button", { class: "btn", title, id, onclick: fn }, label);
  els.undo = btn("↶", "Undo (⌘Z)", () => undo(), "undo");
  els.redo = btn("↷", "Redo (⌘⇧Z)", () => redo(), "redo");
  els.title = titleIn; els.thesis = thesisIn; els.mode = modeSel;
  els.bar = h("div", { class: "bar", "aria-hidden": "true" });
  els.legend = h("div", { class: "legend" });
  els.dial = h("div", { class: "dial" });
  els.rail = h("nav", { class: "rail", "aria-label": "Sections" });
  els.main = h("main", { class: "pane" });
  els.queue = h("aside", { class: "queue", "aria-label": "Gaps: shaky, missing and open claims" });

  app.append(
    h("div", { class: "toolbar" },
      h("div", { class: "brand" }, "Article Constructor"),
      h("div", { class: "actions" },
        btn("Maps", "Your maps in this browser", actions.maps, "maps"),
        btn("Import", "Open a map from a .json file", actions.importFile, "import"),
        btn("Export", "Save this map as a .json file", actions.exportFile, "export"),
        btn("Outline", "Copy the map as a Markdown outline", actions.outline, "outline"),
        btn("Settings", "OpenAlex key and other settings", actions.settings, "settings"),
        els.undo, els.redo, skinSwitch())),
    h("header", { class: "top" },
      h("div", { style: "min-width:0;display:grid;gap:6px" },
        h("div", { class: "toprow" }, h("div", { class: "eyebrow" }, "Title"), modeSel), titleIn,
        h("div", { class: "eyebrow", style: "margin-top:8px" }, "Thesis"), thesisIn),
      h("div", { class: "spectrum" }, els.bar, els.legend)),
    h("div", { class: "panes" },
      h("div", { class: "pane left" }, els.dial, els.rail),
      els.main,
      els.queue));
}

export function paintScope() { paintSpectrum(); paintDial(); paintRail(); paintQueue(); }

export function renderAll(focusClaim) {
  const S = store.S;
  if (document.activeElement !== els.title && els.title.value !== S.title) { els.title.value = S.title; autosize(els.title); }
  const th = richOf(S, "thesisHtml", "thesis");
  if (document.activeElement !== els.thesis && els.thesis.innerHTML !== th) els.thesis.innerHTML = th;
  els.mode.value = S.mode;
  els.undo.disabled = !canUndo(); els.redo.disabled = !canRedo();
  document.title = (S.title ? S.title + " · " : "") + "Article Constructor";
  paintScope(); paintMain(focusClaim);
}

// Open section `id`; with `cid`, also scroll to that claim and put the cursor in it.
// `scroll` false: do not bring the section into view (the caller does it later, or not at all).
export function select(id, cid, scroll = true) {
  store.sel = id; store.pendingDelete = null; store.linkFor = null;
  paintScope(); paintMain(cid);
  if (!cid && scroll) els.main.scrollIntoView({ block: "start", behavior: "auto" });
}

// Put the cursor in a field of claim `cid` (its text by default) after the next paint, and flash the card.
export function focusField(cid, prefix = "ct-") {
  requestAnimationFrame(() => {
    const el = document.getElementById(prefix + cid); if (!el) return;
    el.focus({ preventScroll: true }); el.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
    const card = el.closest(".claim"); if (card && prefix === "ct-") { card.classList.remove("flash"); void card.offsetWidth; card.classList.add("flash"); }
  });
}

// Leaving arrow-drawing: click anywhere but a number, or press Escape.
document.addEventListener("click", e => { if (store.linkFor && !e.target.closest(".num, .linkbar")) { store.linkFor = null; paintMain(); } });
addEventListener("keydown", e => { if (e.key === "Escape" && store.linkFor) { store.linkFor = null; paintMain(); } });

