// A map that everyone with its link can edit: index.html?shared=<name>.
//
// It is kept in Firebase (Firestore, free plan): the map at maps/<name>/map/state as { state: the map as JSON text,
// at: when }, its photos and drawings at maps/<name>/blobs/<id> (base64, in parts if large), and once an hour per
// browser a copy in the backups collection (which nobody can change or delete). The Firebase web config below is not a
// secret: what anyone may do is set by the database's rules. Firebase loads only when a shared map is opened.
//
// Several people can edit at once, and no one's changes are lost (see state/merge.js):
//   base      the saved map this copy last took in; your changes are what differs from it
//   saving    1.5 s after your last change (at most one save every 3 s, at least one every 6 s while you keep
//             typing) a transaction reads the saved map, merges your changes into it and writes the result, so two
//             saves at once both count
//   arriving  someone else's save arrives live and is merged into your copy at once, the cursor staying where it is;
//             while you hold the mouse down (dragging) or have a drawing open, as soon as you let go
// Until a change is saved it is also kept in this browser ("shared-draft:<name>"), so closing the page too early loses
// nothing: it is merged in the next time the map opens here.

import { h, toast } from "../ui/dom.js";
import { store, takeRemote } from "../state/store.js";
import { migrate } from "../state/schema.js";
import { merge, same } from "../state/merge.js";
import { syncLinks, normalizeRows } from "../state/model.js";
import { getPref, setPref, storePrefix } from "./local.js";
import { setRemoteFiles } from "./blobs.js";

const FIREBASE = "10.12.2";
const CONFIG = {
  apiKey: "AIzaSyA7TTblL9j9Gho9u3BFEArUu3oNOKWBNgU",
  authDomain: "article-constructor.firebaseapp.com",
  projectId: "article-constructor",
  storageBucket: "article-constructor.firebasestorage.app",
  messagingSenderId: "769446163983",
  appId: "1:769446163983:web:d35122a0009973a48e557a",
};
const GAP = 3000, QUIET = 1500, LONGEST = 6000, HOUR = 36e5;

export function sharedName() {
  const n = new URLSearchParams(location.search).get("shared");
  return n && /^[a-z0-9-]{1,60}$/.test(n) ? n : null;
}

// Saved text -> the map as this app holds it (migrated, rows and subsection blocks filled in), so copies compare alike.
function norm(text) { const S = migrate(JSON.parse(text)); syncLinks(S); S.sections.forEach(normalizeRows); return S; }

let B = null, name = null, base = null, incoming = null, lastText = null;
let dirty = false, saving = false, again = false, timer = 0, maxTimer = 0, lastWrite = 0, busy = () => false, onStatus = () => {};
let held = false;
const draftKey = () => "shared-draft:" + name;

export const sharedActive = () => !!B;
export const sharedMapName = () => name;
export const putNotifySub = (who, data) => B?.putNotifySub?.(who, data)?.catch?.(() => {}) || Promise.resolve();
export const putNotifyEvent = (id, data) => B?.putNotifyEvent?.(id, data)?.catch?.(() => {}) || Promise.resolve();
export async function signInWithGoogle() {
  const url = f => `https://www.gstatic.com/firebasejs/${FIREBASE}/${f}`;
  const [{ initializeApp, getApps }, A] = await Promise.all([import(url("firebase-app.js")), import(url("firebase-auth.js"))]);
  const app = getApps().find(x => x.name === "ac-auth") || initializeApp(CONFIG, "ac-auth");
  const auth = A.getAuth(app);
  const res = await A.signInWithPopup(auth, new A.GoogleAuthProvider());
  return { email: res.user.email || "", name: res.user.displayName || "", uid: res.user.uid || "" };
}

// Open the shared map `n`. Returns the map, with this browser's unsaved changes from last time merged in.
// `opts.busy()`: true while a change from others must wait (a drawing is open). `opts.status(s)`: "saved", "saving",
// "offline" (not saved yet, trying again).
export async function openShared(n, opts = {}) {
  name = n; busy = opts.busy || busy; onStatus = opts.status || onStatus;
  const backend = (storePrefix === "ac-test:" && window.parent.__acFakeShared?.(n)) || await firebase(n);
  const text = await backend.get();
  if (text == null) throw new Error(`there is no shared map called “${n}”`);
  B = backend; lastText = text; base = norm(text);
  let S = norm(text);
  const draft = getPref(draftKey(), null);
  if (draft && draft.base && draft.S) {
    try { S = merge(draft.base, draft.S, base); } catch (e) { S = norm(text); }
    if (!same(S, base)) { dirty = true; schedule(); toast("Your changes from last time, not saved then, are merged in"); }
    else setPref(draftKey(), null);
  }
  setRemoteFiles({ get: id => B.getFile(id), put: (id, blob) => B.putFile(id, blob) });
  B.watch(arrived, () => onStatus("offline"));
  onStatus(dirty ? "saving" : "saved");
  return S;
}

// Stop following the shared map (another map is being opened). Unsaved changes stay in the draft.
export function leaveShared() {
  if (!B) return;
  B.stop?.(); B = null; base = incoming = null; clearTimeout(timer); clearTimeout(maxTimer); timer = maxTimer = 0;
  setRemoteFiles(null);
}

// The store calls this on every change (the app's save hook).
export function sharedChanged(S) {
  if (!B) return;
  dirty = true;
  keepDraft();
  onStatus("saving");
  schedule();
}
// The unsaved copy, written to this browser at most twice a second (the map can be large).
let draftTimer = 0;
function keepDraft() {
  if (draftTimer) return;
  draftTimer = setTimeout(() => { draftTimer = 0; if (B && dirty) setPref(draftKey(), { base, S: store.S }); }, 500);
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(save, Math.max(QUIET, lastWrite + GAP - Date.now()));
  if (!maxTimer) maxTimer = setTimeout(save, Math.max(LONGEST, lastWrite + GAP - Date.now()));
}

async function save() {
  clearTimeout(timer); clearTimeout(maxTimer); timer = maxTimer = 0;
  if (!B || !dirty) return;
  if (saving) { again = true; return; }
  saving = true; dirty = false;
  const mine = JSON.parse(JSON.stringify(store.S)), from = base, backend = B;
  try {
    let W = null;
    const text = await backend.save(saved => { W = merge(from, mine, saved == null ? from : norm(saved)); return JSON.stringify(W); });
    if (B !== backend) return;
    lastText = text; lastWrite = Date.now();
    // The saved map now holds my changes and everyone else's so far: take it in like a save from someone else.
    incoming = W; takeIn();
    if (!dirty) { clearTimeout(draftTimer); draftTimer = 0; setPref(draftKey(), null); }
    backup(text);
    onStatus(dirty ? "saving" : "saved");
  } catch (e) {
    console.warn("shared map: not saved", e);
    dirty = true; onStatus("offline");
    setTimeout(() => { if (dirty) schedule(); }, 5000);
  } finally {
    saving = false;
    if (again) { again = false; if (dirty) schedule(); }
  }
}

function backup(text) {
  let last = 0; try { last = +localStorage.getItem("ac-shared-backup:" + name) || 0; } catch (e) {}
  if (Date.now() - last < HOUR) return;
  try { localStorage.setItem("ac-shared-backup:" + name, String(Date.now())); } catch (e) {}
  B.backup?.(text);
}

// A saved version arrived (someone's save, or the first reading).
function arrived(text) {
  if (text == null || text === lastText) return;
  lastText = text;
  try { incoming = norm(text); } catch (e) { console.warn("shared map: unreadable version", e); return; }
  takeIn();
}

// Merge the latest saved version into this copy, unless something must not be repainted right now.
function takeIn() {
  if (!incoming || !B) return;
  if (held || busy() || editingWithoutId()) return;   // tried again on pointerup, on blur and every second
  const R = incoming, from = base, mine = store.S;
  incoming = null; base = R;
  const S = merge(from, mine, R);
  if (same(S, mine)) return;
  // Undo and redo copies take in only what just changed here (others' changes), never my own saved changes again.
  keepFocus(() => takeRemote(S, json => merge(mine, JSON.parse(json), S)));
  if (!same(S, R)) { dirty = true; keepDraft(); schedule(); }
}
addEventListener("pointerdown", () => { held = true; }, true);
addEventListener("pointerup", () => { held = false; setTimeout(takeIn, 50); }, true);
addEventListener("pointercancel", () => { held = false; setTimeout(takeIn, 50); }, true);
document.addEventListener("focusout", () => setTimeout(takeIn, 50));
setInterval(() => takeIn(), 1000);
addEventListener("beforeunload", e => { if (B && (dirty || saving)) { save(); e.preventDefault(); e.returnValue = ""; } });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && dirty) save(); });

// A field being typed in that a repaint could not find again: wait until it is left.
function editingWithoutId() {
  const a = document.activeElement;
  return !!a && a !== document.body && !a.id && (a.isContentEditable || a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT");
}

// Repaint, then put the cursor (and the page's scroll) back where it was: the field is found again by its id.
function keepFocus(fn) {
  const a = document.activeElement, id = a && a !== document.body ? a.id : "";
  let sel = null, value = null;
  if (id && a.tagName !== "SELECT" && "selectionStart" in a && a.selectionStart != null) { sel = [a.selectionStart, a.selectionEnd]; value = a.value; }
  else if (id && a.isContentEditable) sel = textOffset(a);
  const [x, y] = [scrollX, scrollY];
  fn();
  scrollTo(x, y);
  const el = id && document.getElementById(id);
  if (!el || el === document.activeElement) return;
  el.focus({ preventScroll: true });
  if (value != null) { if (el.value !== value) el.value = value; try { el.setSelectionRange(...sel); } catch (e) {} }
  else if (sel != null) putCaret(el, sel);
}
function textOffset(el) {
  const s = getSelection(); if (!s.rangeCount || !el.contains(s.focusNode)) return null;
  const r = document.createRange(); r.selectNodeContents(el); r.setEnd(s.focusNode, s.focusOffset);
  return r.toString().length;
}
function putCaret(el, n) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let t, left = n;
  while ((t = w.nextNode())) {
    if (left <= t.length) { const r = document.createRange(); r.setStart(t, left); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return; }
    left -= t.length;
  }
}

// The badge beside the app's name: "Shared", with how saving goes.
export function sharedBadge() {
  const el = h("span", { class: "sharedtag", title: "A shared map: everyone with this page's link can edit it, and sees the others' changes as they are saved" }, "Shared");
  return { el, set: st => { el.dataset.st = st; el.textContent = { saving: "Shared · saving…", offline: "Shared · not saved yet", saved: "Shared · saved" }[st] || "Shared"; } };
}

// ---------- Firebase ----------
const PART = 700000;   // characters of base64 per document (a document holds at most 1 MiB)
async function firebase(n) {
  const url = f => `https://www.gstatic.com/firebasejs/${FIREBASE}/${f}`;
  let F, initializeApp;
  try { [{ initializeApp }, F] = await Promise.all([import(url("firebase-app.js")), import(url("firebase-firestore.js"))]); }
  catch (e) { throw new Error("the shared map could not be reached (check the connection)"); }
  const fs = F.getFirestore(initializeApp(CONFIG, "shared-" + n));
  const ref = F.doc(fs, `maps/${n}/map/state`), file = id => F.doc(fs, `maps/${n}/blobs/${id}`);
  let stop = null;
  const toB64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => no(r.error); r.readAsDataURL(b); });
  return {
    get: async () => { const s = await F.getDoc(ref); return s.exists() ? s.data().state : null; },
    watch: (cb, fail) => { stop = F.onSnapshot(ref, s => { if (s.exists() && !s.metadata.hasPendingWrites) cb(s.data().state); }, fail); },
    stop: () => stop?.(),
    save: update => F.runTransaction(fs, async tx => {
      const s = await tx.get(ref), text = update(s.exists() ? s.data().state : null);
      tx.set(ref, { state: text, at: new Date().toISOString() });
      return text;
    }),
    backup: text => F.addDoc(F.collection(fs, "backups"), { map: n, state: text, at: F.serverTimestamp() }).catch(() => {}),
    getFile: async id => {
      const s = await F.getDoc(file(id)); if (!s.exists()) return null;
      const m = s.data(); let d = m.d || "";
      for (let i = 1; i < (m.parts || 1); i++) { const p = await F.getDoc(file(id + "~" + i)); d += p.exists() ? p.data().d : ""; }
      const bin = atob(d), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: m.type || "application/octet-stream" });
    },
    putFile: async (id, blob) => {
      if (blob.size > 8e6) throw new Error("that file is too large to share (8 MB at most)");
      const d = await toB64(blob), parts = Math.max(1, Math.ceil(d.length / PART));
      for (let i = 1; i < parts; i++) await F.setDoc(file(id + "~" + i), { d: d.slice(i * PART, (i + 1) * PART) });
      await F.setDoc(file(id), { type: blob.type || "application/octet-stream", parts, d: d.slice(0, PART) });
    },
    putNotifySub: (who, data) => F.setDoc(F.doc(fs, `maps/${n}/notify_subs/${who}`), data),
    putNotifyEvent: (id, data) => F.setDoc(F.doc(fs, `maps/${n}/notify_events/${id}`), data),
  };
}
