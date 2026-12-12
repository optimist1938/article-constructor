// The open map and the page's view state, plus undo and redo.
//
// `store.S` is the map (the JSON that is saved). The rest is view state that is never saved:
//   sel            id of the open section
//   gapScope       what the Gaps list, bar and dial count: "sec" (open section) or "all" (whole paper)
//   linkFor        id of the claim whose arrows are being drawn, or null
//   pendingDelete  id of a section waiting for "Delete?" to be confirmed, or null
//
// Every change goes through act(fn): it records an undo step, runs fn, saves and re-renders.
// Typing in a text field is the exception: the field calls endTyping() on focus, then snapshot(key) and changed()
// on each keystroke, without re-rendering. Repeated snapshots with one key merge, so a field visit is one undo step.

import { secById, normalizeRows, syncLinks } from "./model.js";

export const store = { S: null, sel: null, gapScope: "sec", linkFor: null, pendingDelete: null, showResolved: false };

const UNDO_MAX = 100;
const undoStack = [], redoStack = [];
let lastSnapKey = null;
const hooks = { render: () => {}, save: () => {} };

// main.js connects the renderer and the storage here, so this module needs neither.
export function setHooks(h) { Object.assign(hooks, h); }

// Replace the open map (opening a map, importing). Clears undo and redo.
export function load(S) {
  store.S = S;
  syncLinks(S);
  store.S.sections.forEach(normalizeRows);
  undoStack.length = redoStack.length = 0; lastSnapKey = null;
  store.linkFor = null; store.pendingDelete = null;
  if (!secById(S, store.sel)) store.sel = S.sections[0]?.id ?? null;
}

// Record an undo step. A `key` merges repeated snapshots with the same key into one step (typing in one field).
export function snapshot(key) {
  if (key && key === lastSnapKey) return;
  lastSnapKey = key || null;
  undoStack.push(JSON.stringify(store.S));
  if (undoStack.length > UNDO_MAX) undoStack.shift();
  redoStack.length = 0;
}

// A text field calls this when it gets focus, so the next snapshot(key) starts a new undo step even for the same field.
export function endTyping() { lastSnapKey = null; }

export function changed() { hooks.save(store.S); }

export function act(fn) {
  snapshot(); fn();
  syncLinks(store.S);
  store.S.sections.forEach(normalizeRows);
  changed(); hooks.render();
}

// A change that should not be an undo step of its own (paper details arriving from OpenAlex).
export function quietAct(fn) { fn(); changed(); hooks.render(); }

function restore(json) {
  store.S = JSON.parse(json); lastSnapKey = null;
  if (!secById(store.S, store.sel)) store.sel = store.S.sections[0]?.id ?? null;
  if (store.linkFor && !store.S.sections.some(x => x.claims.some(c => c.id === store.linkFor))) store.linkFor = null;
  changed(); hooks.render();
}
// Someone else's changes arrived (a shared map, see storage/shared.js): `S` is the map with them merged in, and
// `rebase(json)` merges them into a copy kept for undo or redo, so undoing your own step does not undo theirs.
// Not an undo step of its own, and not saved again (it came from the saved copy).
export function takeRemote(S, rebase) {
  for (const st of [undoStack, redoStack]) st.forEach((json, i) => { st[i] = JSON.stringify(rebase(json)); });
  store.S = S;
  syncLinks(S);
  S.sections.forEach(normalizeRows);
  if (!secById(S, store.sel)) store.sel = S.sections[0]?.id ?? null;
  if (store.linkFor && !S.sections.some(x => x.claims.some(c => c.id === store.linkFor))) store.linkFor = null;
  hooks.render();
}
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;
export function undo() {
  if (!undoStack.length) return false;
  redoStack.push(JSON.stringify(store.S));
  restore(undoStack.pop());
  return true;
}
export function redo() {
  if (!redoStack.length) return false;
  undoStack.push(JSON.stringify(store.S));
  restore(redoStack.pop());
  return true;
}
