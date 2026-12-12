// Start-up: choose which map to open, connect the store to the renderer and to storage, and wire the toolbar.
//
// Which map opens:
//   0. ?shared=<name>  a map everyone with the link edits, kept online (see storage/shared.js)
//   1. ?map=<url>  a map file on the web (a saved copy is kept in the browser; opening the address again reopens it)
//   2. the map that was open last in this browser
//   3. on a first visit, the example map (examples/attention-is-all-you-need.json)
// A section id after # in the address (index.html#s-model) opens that section.

import { h, toast, dialog } from "./ui/dom.js";
import { store, setHooks, load, act, undo, redo, canUndo, canRedo } from "./state/store.js";
import { blankMap, parseMap, migrate } from "./state/schema.js";
import * as local from "./storage/local.js";
import { exportText, fileNameFor, download, pickFile, outlineText } from "./storage/file.js";
import { mapParam, fetchMapText } from "./storage/url.js";
import { packBlobs, unpackBlobs, sweepBlobs } from "./storage/blobs.js";
import { me, setMyName } from "./storage/me.js";
import { sharedName, openShared, sharedChanged, leaveShared, sharedActive, sharedBadge, signInWithGoogle } from "./storage/shared.js";
import { notifyPrefs, saveNotifyPrefs } from "./storage/notify.js";
import { drawingIsOpen } from "./grid/draw.js";
import { els, buildShell, renderAll, select } from "./ui/render.js";
import { secById } from "./state/model.js";
import "./ui/touchhold.js";

const EXAMPLE_URL = "examples/attention-is-all-you-need.json";
let mapId = null;

function paintUndo() { els.undo.disabled = !canUndo(); els.redo.disabled = !canRedo(); }
setHooks({
  render: () => renderAll(),
  save: S => {
    paintUndo();
    if (sharedActive()) { sharedChanged(S); return; }
    local.autosave(mapId, S, ok => { if (!ok) toast("Not saved: this browser refused to store the map. Export it as a file to keep it."); });
  },
});

// ---------- opening maps ----------
function openMap(id, focusFirst) {
  local.flush();
  if (sharedActive()) { leaveShared(); badge.el.remove(); history.replaceState(null, "", location.pathname + location.hash); }
  const S = local.getMap(id);
  if (!S) { toast("That map is no longer in this browser"); return false; }
  mapId = id; local.setCurrent(id);
  store.sel = null; store.gapScope = "sec";
  load(S); renderAll();
  if (focusFirst) requestAnimationFrame(() => { els.title.focus(); els.title.select(); });
  return true;
}
function addAndOpen(S, extra) {
  const id = local.createMap(S, extra);
  if (!id) { toast("This browser refused to store the map."); return null; }
  openMap(id);
  return id;
}
// Text of a .json map -> a new map in this browser, opened. Returns its id, or null (and says why).
// Photos and drawings carried in the file (`files`) are put back into this browser; the map shows them once they are in.
export function importText(text, extra) {
  let S; try { S = parseMap(text); } catch (e) { toast(e.message); return null; }
  const files = S.files; delete S.files;
  const id = addAndOpen(S, extra);
  if (id && files) unpackBlobs(files).then(() => renderAll(), () => toast("Some photos in the file could not be read"));
  return id;
}
async function exampleMap() {
  const inline = document.getElementById("example-map");   // the single-file copy carries the example inside it
  const text = inline ? inline.textContent : await fetch(EXAMPLE_URL).then(r => r.ok ? r.text() : null).catch(() => null);
  try { return text ? parseMap(text) : null; } catch (e) { return null; }
}
async function openFromUrl(url) {
  const saved = local.findBySource(url);
  if (saved && openMap(saved.id)) {
    toast("Opened your saved copy of this map", "Reload from the address", () => reloadFromUrl(url, saved.id));
    return true;
  }
  try { return !!importText(await fetchMapText(url), { source: url }); }
  catch (e) { toast("Could not open the map: " + e.message); return false; }
}
async function reloadFromUrl(url, id) {
  try {
    const S = parseMap(await fetchMapText(url)), files = S.files; delete S.files;
    if (files) await unpackBlobs(files);
    local.saveMap(id, S, { source: url }); openMap(id); toast("Reloaded from the address");
  } catch (e) { toast("Could not reload: " + e.message); }
}

// ---------- toolbar actions ----------
const when = iso => { try { return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); } catch (e) { return ""; } };
function mapsDialog() {
  local.flush();
  const url = h("input", { class: "urlin", type: "url", placeholder: "https://…/map.json or a GitHub file link", "aria-label": "Address of a map file" });
  let close;
  const list = h("div", { class: "maplist" }, ...local.listMaps().map(m => h("div", { class: "mapitem" + (m.id === mapId ? " on" : "") },
    h("button", { class: "mapopen", onclick: () => { close(); openMap(m.id); } }, h("strong", {}, m.title || "Untitled"),
      h("span", {}, (m.source ? "from the web · " : "") + "changed " + when(m.updatedAt))),
    h("button", { class: "ibtn", title: "Make a copy", onclick: () => { const S = local.getMap(m.id); if (!S) return; S.title = (S.title || "Untitled") + " (copy)"; close(); addAndOpen(S); } }, "Copy"),
    h("button", { class: "ibtn danger", title: "Delete from this browser", onclick: () => {
      if (!confirm(`Delete “${m.title || "Untitled"}” from this browser? This cannot be undone. Export it first to keep a copy.`)) return;
      local.deleteMap(m.id); close();
      if (m.id === mapId) { const next = local.listMaps()[0]; if (next) openMap(next.id); else addAndOpen(blankMap()); }
      mapsDialog();
    } }, "Delete"))));
  close = dialog("Maps in this browser",
    sharedActive() && h("p", { class: "fine" }, "You are on a shared map: everyone with its link can edit it. Opening one of your maps below leaves it; its link brings you back."),
    h("div", { class: "row-actions" },
      h("button", { class: "btn primary", onclick: () => { close(); addAndOpen(blankMap()); requestAnimationFrame(() => { els.title.focus(); els.title.select(); }); } }, "New map"),
      h("button", { class: "btn", onclick: async () => { close(); const S = await exampleMap(); if (S) addAndOpen(S); else toast("The example map could not be loaded"); } }, "Add the example map")),
    list,
    h("form", { class: "urlform", onsubmit: async e => {
        e.preventDefault(); const u = url.value.trim(); if (!u) return;
        close(); if (await openFromUrl(u)) history.replaceState(null, "", "?map=" + encodeURIComponent(u));
      } },
      h("label", {}, "Open a map from the web"), h("div", { class: "row-actions" }, url, h("button", { class: "btn" }, "Open"))),
    h("p", { class: "fine" }, "Maps are kept in this browser only. Export a map to keep it as a file or to share it."));
}
async function importFile() { const text = await pickFile(); if (text != null && importText(text)) toast("Map imported"); }
async function exportFile() { local.flush(); download(fileNameFor(store.S), exportText(store.S, await packBlobs(store.S))); }
function outline() {
  const text = outlineText(store.S);
  const fallback = () => {
    const ta = h("textarea", { readonly: true, class: "outline", "aria-label": "Outline" }); ta.value = text;
    dialog("Copy the outline", h("p", { class: "fine" }, "Select all and copy, then paste it wherever you need it."), ta);
    ta.focus(); ta.select();
  };
  try { navigator.clipboard.writeText(text).then(() => toast("Outline copied as Markdown"), fallback); } catch (e) { fallback(); }
}
function settings() {
  const np = notifyPrefs();
  const name = h("input", { value: me().name, placeholder: "Your name", "aria-label": "Your name" });
  const key = h("input", { type: "password", autocomplete: "off", value: local.getPref("openalexKey", ""), placeholder: "optional", "aria-label": "Your OpenAlex API key" });
  const email = h("input", { type: "email", value: np.email, placeholder: "you@gmail.com", "aria-label": "Gmail address for notifications" });
  const onThread = h("input", { type: "checkbox", checked: np.onThread });
  const onSection = h("input", { type: "checkbox", checked: np.onSection });
  const cadence = h("select", { "aria-label": "Digest frequency" },
    h("option", { value: "daily", selected: np.cadence === "daily" }, "Daily digest (only if there are updates)"),
    h("option", { value: "hourly", selected: np.cadence === "hourly" }, "Hourly digest (only if there are updates)"),
    h("option", { value: "off", selected: np.cadence === "off" }, "Off (no emails)"));
  let googleUid = np.googleUid || "";
  const googleBtn = h("button", { type: "button", class: "btn", onclick: async () => {
    try {
      const u = await signInWithGoogle();
      if (u.email) email.value = u.email;
      if (u.name && !name.value.trim()) name.value = u.name;
      googleUid = u.uid;
      toast("Signed in as " + (u.email || u.name));
    } catch (e) { toast("Google sign-in unavailable: " + (e.message || "check Firebase Auth settings")); }
  } }, googleUid ? "Google connected" : "Sign in with Google");
  let close;
  close = dialog("Settings",
    h("label", { class: "setting" }, h("strong", {}, "Your name"), name,
      h("span", { class: "fine" }, "Shown on the claims, comments and replies you write, so others see who wrote what. Kept in this browser; changing it also changes it on what you wrote on this map.")),
    h("div", { class: "setting" }, h("strong", {}, "Gmail notifications (shared maps)"),
      h("div", { class: "row-actions" }, email, googleBtn),
      h("label", { class: "ncheck" }, onThread, "Notify me when my thread is replied to or resolved"),
      h("label", { class: "ncheck" }, onSection, "Notify me on new comments in sections I created"),
      cadence,
      h("span", { class: "fine" }, "Only high-signal events (comments & resolutions, never routine edits) are batched into one short, deduplicated digest with direct links.")),
    h("label", { class: "setting" }, h("strong", {}, "Your OpenAlex API key"), key,
      h("span", { class: "fine" }, "Paper details and suggestions come from OpenAlex. Without a key each visitor gets a small free daily allowance of title searches. A free key from openalex.org raises it. The key is stored only in this browser and sent only to OpenAlex with your own requests.")),
    h("div", { class: "row-actions" },
      h("button", { class: "btn primary", onclick: async () => {
        local.setPref("openalexKey", key.value.trim());
        const n = name.value.trim(); if (n !== me().name) act(() => setMyName(store.S, n));
        await saveNotifyPrefs({ email: email.value.trim(), onThread: onThread.checked, onSection: onSection.checked, cadence: cadence.value, googleUid });
        close(); toast("Settings saved"); } }, "Save"),
      h("button", { class: "btn", onclick: () => { try { localStorage.removeItem(local.storePrefix + "oa-cache"); } catch (e) {} toast("Paper cache cleared"); } }, "Clear the paper cache")));
}

// ---------- keyboard: undo and redo outside text fields (inside a field the browser's own undo applies) ----------
document.addEventListener("keydown", e => {
  const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if (!mod || (k !== "z" && k !== "y")) return;
  const t = e.target; if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable || t.closest?.(".drawpad"))) return;
  e.preventDefault();
  const ok = (k === "y" || e.shiftKey) ? redo() : undo();
  if (!ok) toast(k === "y" || e.shiftKey ? "Nothing to redo" : "Nothing to undo");
});

// ---------- start ----------
buildShell(document.getElementById("app"), { maps: mapsDialog, importFile, exportFile, outline, settings });
const badge = sharedBadge();
async function start() {
  const sn = sharedName();
  if (sn) {
    try {
      const S = await openShared(sn, { busy: drawingIsOpen, status: badge.set });
      mapId = null; store.sel = null; store.gapScope = "sec";
      load(S); renderAll();
      document.querySelector(".brand").append(badge.el);
      return;
    } catch (e) { toast("Could not open the shared map: " + e.message); history.replaceState(null, "", location.pathname); }
  }
  const u = mapParam();
  if (u && await openFromUrl(u)) return;
  const cur = local.currentId(), list = local.listMaps();
  if (cur && local.getMap(cur) && openMap(cur)) return;
  if (list[0] && openMap(list[0].id)) return;
  addAndOpen((await exampleMap()) || blankMap());
}
// The test page (tests/index.html) opens the app with ?store=test and drives it through this handle.
if (local.storePrefix === "ac-test:") window.__ac = { store, act, undo, redo, load, migrate, exportText, importText, local, openMap, packBlobs, get mapId() { return mapId; } };
function openHashSection() {
  const raw = decodeURIComponent(location.hash.slice(1));
  if (!raw || !store.S) return;
  if (raw.startsWith("sec=")) {
    const p = new URLSearchParams(raw), sid = p.get("sec"), cid = p.get("claim");
    if (sid && secById(store.S, sid)) { store.gapScope = "sec"; select(sid, cid || null); }
    return;
  }
  if (secById(store.S, raw)) { store.gapScope = "sec"; store.sel = raw; renderAll(); }
}
addEventListener("hashchange", openHashSection);
window.__acReady = start().catch(e => { console.error(e); addAndOpen(blankMap()); }).then(openHashSection);
// Photos and drawings that no map in this browser uses any more (their map or card was deleted) are let go, once
// the app has started; never while it runs, so undo can still bring them back.
window.__acReady.then(() => { local.flush(); return sweepBlobs([store.S, ...local.listMaps().map(m => local.getMap(m.id))].filter(Boolean)); }).catch(() => {});
