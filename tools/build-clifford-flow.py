#!/usr/bin/env python3
"""Build clifford-flow/index.html, the shared copy of the "Clifford Flow Paper Map" that anyone with the link can edit.

The map was made as a claude.ai artifact, which saves through `window.claude.use(...)`. This copy is that same page
with `window.claude` supplied by Firebase (Firestore, free plan) instead:

  db      -> the map is saved at maps/clifford-flow/map/state (at most one write every 3 seconds), and every open
             copy of the page sees the others' changes live (onSnapshot).
  assets  -> a picture added on the page is kept in maps/clifford-flow/blobs/<id> (in parts if it is large).
  mcp, room, user -> not available here: paper search uses OpenAlex directly, and there are no live cursors.

Every hour of editing in a browser also adds a copy of the map to backups/ (which nobody can change or delete).

Usage:  python3 tools/build-clifford-flow.py <artifact index.html>  (writes clifford-flow/index.html)
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
FIREBASE = "10.12.2"
CONFIG = """{
  apiKey: "AIzaSyA7TTblL9j9Gho9u3BFEArUu3oNOKWBNgU",
  authDomain: "article-constructor.firebaseapp.com",
  projectId: "article-constructor",
  storageBucket: "article-constructor.firebasestorage.app",
  messagingSenderId: "769446163983",
  appId: "1:769446163983:web:d35122a0009973a48e557a"
}"""

SHIM = """<script type="module" data-keep>
// window.claude for this copy of the map, backed by Firebase (see tools/build-clifford-flow.py).
// The web config below is not a secret: what anyone may do is set by the database's rules.
import { initializeApp } from "https://www.gstatic.com/firebasejs/%(v)s/firebase-app.js";
import { getFirestore, doc, getDoc, setDoc, onSnapshot, collection, addDoc, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/%(v)s/firebase-firestore.js";
const fs = getFirestore(initializeApp(%(config)s));
const ROOT = "maps/clifford-flow";
const code = e => ({ code: String((e && e.code) || "error").replace(/^firestore\\//, "") });
const snapOf = s => ({ exists: s.exists(), data: () => s.data(), metadata: s.metadata });

// A saved copy of the map at most once an hour per browser, for going back if something goes wrong.
const HOUR = 36e5;
function backup(d) {
  let last = 0; try { last = +localStorage.getItem("cf-backup-at") || 0; } catch (e) {}
  if (!d || typeof d.state !== "string" || Date.now() - last < HOUR) return;
  try { localStorage.setItem("cf-backup-at", String(Date.now())); } catch (e) {}
  addDoc(collection(fs, "backups"), { map: "clifford-flow", state: d.state, at: serverTimestamp() }).catch(() => {});
}

// One document. set() writes at most once every 3 seconds; the latest data wins, and every caller learns the outcome.
const GAP = 3000, docs = new Map();
function docApi(path) {
  if (docs.has(path)) return docs.get(path);
  const ref = doc(fs, ROOT + "/" + path);
  let last = 0, timer = 0, data = null, waiting = [];
  async function flush() {
    timer = 0; last = Date.now();
    const d = data, w = waiting; data = null; waiting = [];
    try { await setDoc(ref, d); w.forEach(x => x[0]()); backup(d); }
    catch (e) { w.forEach(x => x[1](code(e))); }
  }
  const api = {
    get: async () => { try { return snapOf(await getDoc(ref)); } catch (e) { throw code(e); } },
    onSnapshot: (ok, no) => onSnapshot(ref, s => ok(snapOf(s)), e => no && no(code(e))),
    set: d => new Promise((ok, no) => {
      data = d; waiting.push([ok, no]);
      if (!timer) timer = setTimeout(flush, Math.max(0, last + GAP - Date.now()));
    }),
  };
  docs.set(path, api);
  return api;
}

// Pictures: base64 in documents of at most PART characters (a document holds at most 1 MiB).
const PART = 700000;
const toB64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => no(r.error); r.readAsDataURL(b); });
async function upload(blob) {
  if (blob.size > 8e6) throw new Error("that file is too large (8 MB at most)");
  const id = crypto.randomUUID().replace(/-/g, ""), d = await toB64(blob), n = Math.max(1, Math.ceil(d.length / PART));
  for (let i = 1; i < n; i++) await setDoc(doc(fs, ROOT + "/blobs/" + id + "~" + i), { d: d.slice(i * PART, (i + 1) * PART) });
  await setDoc(doc(fs, ROOT + "/blobs/" + id), { type: blob.type || "application/octet-stream", parts: n, d: d.slice(0, PART) });
  got.set(id, Promise.resolve(blob));
  return { id };
}
const got = new Map();
window.__cfBlob = id => {
  if (!got.has(id)) got.set(id, (async () => {
    const s = await getDoc(doc(fs, ROOT + "/blobs/" + id)); if (!s.exists()) return null;
    const m = s.data(); let d = m.d || "";
    for (let i = 1; i < (m.parts || 1); i++) { const p = await getDoc(doc(fs, ROOT + "/blobs/" + id + "~" + i)); d += p.exists() ? p.data().d : ""; }
    const bin = atob(d), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: m.type || "application/octet-stream" });
  })().catch(() => { got.delete(id); return null; }));
  return got.get(id);
};

const none = () => Promise.reject(Object.assign(new Error("not available on this page"), { code: "not_granted" }));
window.claude = { use: n => n === "db" ? Promise.resolve({ doc: docApi }) : n === "assets" ? Promise.resolve({ upload }) : none() };
</script>
""" % {"v": FIREBASE, "config": CONFIG}

EX = "https://esm.sh/@excalidraw/excalidraw@0.18.0"
DEPS = "deps=react@19.1.0,react-dom@19.1.0"

# (old, new, how many times old must occur)
PATCHES = [
    # Files come from Firestore, not from the artifact's /_blob/ address.
    ('const blobUrl = id => "/_blob/" + encodeURIComponent(id);\n'
     'async function getBlob(id) { try { const r = await fetch(blobUrl(id)); return r.ok ? await r.blob() : null; } catch (e) { return null; } }',
     'async function getBlob(id) { try { return window.__cfBlob ? await window.__cfBlob(id) : null; } catch (e) { return null; } }\n'
     'const objUrls = new Map();\n'
     'const blobObjUrl = id => { if (!objUrls.has(id)) objUrls.set(id, getBlob(id).then(b => b ? URL.createObjectURL(b) : null)); return objUrls.get(id); };'),
    # A picture is shown from a copy made here (an object URL), so an SVG drawing keeps its fonts.
    ('function svgCopy(id) {\n  if (!svgCopies.has(id)) svgCopies.set(id, fetch(blobUrl(id), { method: "HEAD" })\n'
     '    .then(r => r.ok && /svg/i.test(r.headers.get("content-type") || "") ? fetch(blobUrl(id)).then(x => x.blob())\n'
     '      .then(b => URL.createObjectURL(new Blob([b], { type: "image/svg+xml" }))) : null)\n'
     '    .catch(() => null));\n  return svgCopies.get(id);\n}\n', ''),
    ('  el.src = blobUrl(id);\n  if (photo) svgCopy(id).then(u => { if (u) el.src = u; });\n',
     '  blobObjUrl(id).then(u => { if (u) el.src = u; else el.classList.add("gone"); });\n'),
    # Excalidraw from esm.sh (the artifact serves its own copy).
    ('window.EXCALIDRAW_ASSET_PATH = ownFile("ex/");', f'window.EXCALIDRAW_ASSET_PATH = "{EX}/dist/prod/";'),
    ('href: ownFile("ex/index.css")', f'href: "{EX}/dist/prod/index.css"'),
    ('import(ownFile("ex/m/react@19.1.0/index.js")), import(ownFile("ex/m/react-dom@19.1.0/client/index.js")), import(ownFile("ex/m/@excalidraw/excalidraw@0.18.0/index.js"))',
     f'import("https://esm.sh/react@19.1.0"), import("https://esm.sh/react-dom@19.1.0/client?{DEPS}"), import("{EX}?bundle&{DEPS}")'),
    # Typst (formulas) from jsDelivr, as in js/ui/math.js (the artifact serves the compiler and fonts itself).
    ('    const fonts = ["typst/NewCMMath-Regular.otf", "typst/NewCM10-Regular.otf", "typst/PatrickHand.ttf"].map(ownFile);\n'
     '    $typst.setCompilerInitOptions({ beforeBuild: [loadFonts(fonts, { assets: false })], getModule: () => ownFile("typst/compiler.wasm") });\n'
     '    $typst.setRendererInitOptions({ getModule: () => ownFile("typst/renderer.wasm") });\n',
     '    const cdn = "https://cdn.jsdelivr.net/npm/@myriaddreamin/";\n'
     '    $typst.setCompilerInitOptions({ beforeBuild: [loadFonts(["https://cdn.jsdelivr.net/fontsource/fonts/patrick-hand@5.3.0/latin-400-normal.ttf"])],\n'
     '      getModule: () => cdn + "typst-ts-web-compiler@0.7.0/pkg/typst_ts_web_compiler_bg.wasm" });\n'
     '    $typst.setRendererInitOptions({ getModule: () => cdn + "typst-ts-renderer@0.7.0/pkg/typst_ts_renderer_bg.wasm" });\n'),
    # Saves: wait a little longer between them (the free plan allows about 20,000 writes a day).
    ('clearTimeout(saveTimer); saveTimer = setTimeout(saveY, 900);', 'clearTimeout(saveTimer); saveTimer = setTimeout(saveY, 1500);'),
    ('if (!maxTimer) maxTimer = setTimeout(saveY, 4000);', 'if (!maxTimer) maxTimer = setTimeout(saveY, 6000);'),
    # The Firebase module may take a moment to load.
    ('else if (tries > 0) setTimeout(() => wait(tries - 1), 250);\n})(40);', 'else if (tries > 0) setTimeout(() => wait(tries - 1), 250);\n})(120);'),
    ('<link rel="artifact-thumbnail" href="thumb.png">\n', ''),
    # Its own key for a browser's unsaved draft, apart from the artifact's.
    ('const DRAFT_KEY = "cf-paper-map-draft-v1";', 'const DRAFT_KEY = "cf-paper-map-shared-draft-v1";'),
]


def build(src: str) -> str:
    # The artifact's file starts with a small wrapper document; the page proper starts at its own <!DOCTYPE html>.
    i = src.find("<!DOCTYPE html>")
    if i > 0:
        src = src[i:]
    for old, new in PATCHES:
        n = src.count(old)
        if n != 1:
            sys.exit(f"expected one match, found {n}: {old[:80]!r}")
        src = src.replace(old, new)
    if "blobUrl(" in src:
        sys.exit("blobUrl is still used somewhere: patch that use too")
    j = src.find("<script data-keep>")
    return src[:j] + SHIM + src[j:]


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    out = ROOT / "clifford-flow" / "index.html"
    out.parent.mkdir(exist_ok=True)
    out.write_text(build(pathlib.Path(sys.argv[1]).read_text()))
    print("wrote", out)
