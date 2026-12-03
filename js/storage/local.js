// Maps kept in this browser (localStorage). Nothing here leaves the browser.
//
// Keys (all start with a prefix, normally "ac:"):
//   <p>index        list of maps: [{ id, title, updatedAt, source? }]; `source` is the URL a map was opened from
//   <p>map:<id>     one map, as JSON
//   <p>current      id of the map that was open last
//   <p>pref:<name>  small settings (look, OpenAlex key)
// The test page opens the app with ?store=test, which switches the prefix to "ac-test:" so tests never touch real maps.

import { uid } from "../state/model.js";
import { migrate } from "../state/schema.js";

const P = new URLSearchParams(location.search).get("store") === "test" ? "ac-test:" : "ac:";
export const storePrefix = P;

const read = (k, dflt) => { try { const v = localStorage.getItem(P + k); return v == null ? dflt : JSON.parse(v); } catch (e) { return dflt; } };
function write(k, v) {
  try { localStorage.setItem(P + k, JSON.stringify(v)); return true; }
  catch (e) { return false; }   // storage full or blocked (private browsing in some browsers)
}

export const listMaps = () => read("index", []);
export function getMap(id) { const m = read("map:" + id, null); return m ? migrate(m) : null; }
export const currentId = () => read("current", null);
export const setCurrent = id => write("current", id);
export const findBySource = url => listMaps().find(x => x.source === url) || null;

// Store a map under `id`, creating its index entry if needed. Returns false when the browser refused to store it.
export function saveMap(id, S, extra = {}) {
  if (!write("map:" + id, S)) return false;
  const idx = listMaps(), at = idx.findIndex(x => x.id === id);
  const entry = { ...(at >= 0 ? idx[at] : {}), ...extra, id, title: S.title || "Untitled", updatedAt: new Date().toISOString() };
  if (at >= 0) idx[at] = entry; else idx.unshift(entry);
  return write("index", idx);
}
export function createMap(S, extra = {}) { const id = uid("m"); return saveMap(id, S, extra) ? id : null; }
export function deleteMap(id) {
  if (pending && pending.id === id) { pending = null; clearTimeout(timer); }   // a waiting autosave must not bring it back
  try { localStorage.removeItem(P + "map:" + id); } catch (e) {}
  write("index", listMaps().filter(x => x.id !== id));
  if (currentId() === id) write("current", null);
}

export const getPref = (name, dflt) => read("pref:" + name, dflt);
export const setPref = (name, v) => write("pref:" + name, v);

// Remove everything under the prefix (used by the tests, only with the test prefix).
export function clearAll() {
  if (P !== "ac-test:") throw new Error("clearAll is only for the test store");
  pending = null; clearTimeout(timer);
  for (const k of Object.keys(localStorage)) if (k.startsWith(P)) localStorage.removeItem(k);
}

// Autosave: the open map is written a moment after the last change, and at once when the page is hidden.
let pending = null, timer = 0, onResult = () => {};
export function autosave(id, S, cb) {
  pending = { id, S }; if (cb) onResult = cb;
  clearTimeout(timer); timer = setTimeout(flush, 400);
}
export function flush() {
  clearTimeout(timer);
  if (!pending) return;
  const { id, S } = pending; pending = null;
  onResult(saveMap(id, S));
}
addEventListener("pagehide", flush);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
