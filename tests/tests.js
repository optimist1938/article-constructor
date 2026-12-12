// Browser tests for the core actions. Open tests/index.html from a local server (python3 tools/serve.py),
// or run them headless with python3 tools/run_tests.py.
//
// The app runs in an iframe with ?store=test (its own storage, see js/storage/local.js) and is driven with real DOM
// events. OpenAlex is replaced by a stub (`fakeFetch`), so the tests need no network.

import { parsePaper } from "../js/refs/parse.js";
import { migrate, validate, parseMap, SCHEMA_VERSION } from "../js/state/schema.js";
import { syncLinks } from "../js/state/model.js";
import { outlineText } from "../js/storage/file.js";
import { merge } from "../js/state/merge.js";

const FIXTURE = {
  schemaVersion: 1, mode: "plan", title: "Test map", thesis: "A thesis.",
  sections: [
    { id: "s1", kind: "main", title: "First", purpose: "", claims: [
      { id: "a", status: "missing", text: "Claim A", note: "", from: [], row: 0, evidence: [
        { src: "arXiv:1409.0473", note: "", meta: { title: "Paper One", authors: ["Ann Author"], year: "2015", venue: "", url: "" } },
        { src: "arXiv:1412.6980", note: "", meta: { title: "Paper Two", authors: ["Bob Writer"], year: "2015", venue: "", url: "" } }] },
      { id: "b", status: "backed", text: "Claim B", note: "", from: [], row: 1, evidence: [] },
      { id: "c", status: "shaky", text: "Claim C", note: "", from: [], row: 2, evidence: [] }] },
    { id: "s2", kind: "appendix", title: "Second", purpose: "", claims: [
      { id: "d", status: "question", text: "Claim D", note: "", from: [], row: 0, evidence: [] }] },
  ],
};

// OpenAlex stand-in: one known work; autocomplete finds nothing.
function fakeFetch(url) {
  const u = new URL(url), json = o => Promise.resolve(new Response(JSON.stringify(o), { status: 200, headers: { "Content-Type": "application/json" } }));
  if (u.pathname.startsWith("/works/doi:10.48550/arXiv.1706.03762"))
    return json({ id: "https://openalex.org/W2626778328", doi: "https://doi.org/10.48550/arXiv.1706.03762", display_name: "Attention Is All You Need", publication_year: 2017,
      authorships: [{ author: { display_name: "Ashish Vaswani" } }], locations: [{ source: { type: "conference", display_name: "Neural Information Processing Systems" }, landing_page_url: "" }] });
  if (u.pathname.startsWith("/autocomplete")) return json({ results: [] });
  return Promise.resolve(new Response("{}", { status: 404 }));
}

// ---------- harness ----------
const frame = document.getElementById("app");
let W, D, ac;
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
const frames = async (n = 2) => { for (let i = 0; i < n; i++) await new Promise(r => W.requestAnimationFrame(r)); };
const $ = sel => D.querySelector(sel);
const $$ = sel => [...D.querySelectorAll(sel)];
const S = () => ac.store.S;
const claim = id => S().sections.flatMap(x => x.claims).find(c => c.id === id);
function assert(ok, msg) { if (!ok) throw new Error(msg); }
const eq = (a, b, msg) => assert(JSON.stringify(a) === JSON.stringify(b), `${msg}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
const center = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r }; };
const ptr = (target, type, x, y) => target.dispatchEvent(new W.PointerEvent(type, { clientX: x, clientY: y, button: 0, buttons: 1, bubbles: true, cancelable: true, pointerId: 1, isPrimary: true }));
// Press on `el`, move in steps to the point `to()` returns (read after scrolling `el` into view), release there.
async function drag(el, to) {
  el.scrollIntoView({ block: "center" }); await frames();
  const a = center(el), { x, y } = to();
  ptr(el, "pointerdown", a.x, a.y);
  for (let i = 1; i <= 6; i++) { ptr(W, "pointermove", a.x + (x - a.x) * i / 6, a.y + (y - a.y) * i / 6); await tick(); }
  ptr(W, "pointerup", x, y);
  await frames();
}

async function loadApp(query = "") {
  await new Promise(r => { frame.onload = r; frame.src = "../index.html?store=test&t=" + Date.now() + query; });
  W = frame.contentWindow; D = W.document;
  W.fetch = fakeFetch;
  for (let i = 0; i < 100 && !W.__ac; i++) await tick(20);
  if (!W.__ac) {
    // Usually a module that failed to load: list what the frame fetched (status 0 = no connection).
    progress("app did not start; files: " + W.performance.getEntriesByType("resource").map(e => e.name.split("/").slice(-2).join("/") + ":" + (e.responseStatus ?? "?")).join(" "));
    throw new Error("the app did not start in the test frame");
  }
  await W.__acReady;
  ac = W.__ac;
}
// A fresh copy of the fixture, opened in section `sec`.
async function fresh(sec = "s1") {
  ac.local.clearAll();
  ac.local.setPref("me", { name: "Tess", who: "u-tess" });   // a name for comments, so a new one opens on its text
  ac.importText(JSON.stringify(FIXTURE));
  $(`[data-sid="${sec}"]`).click();
  await frames();
}

// Put `text` in a comment editor with the cursor at its end, as if typed. Mention tags already in it are kept.
function typeIn(field, text) {
  field.focus();
  const tags = [...field.childNodes].filter(n => n.nodeType === 1 && n.classList.contains("mention"));
  if (!tags.length) field.textContent = text; else field.append(text);
  const last = field.lastChild, r = D.createRange(); r.setStart(last, last.length); r.collapse(true);
  const sl = W.getSelection(); sl.empty(); sl.addRange(r);
  field.dispatchEvent(new W.Event("input", { bubbles: true }));
}

// A stand-in for the online copy of a shared map (Firebase in the app): the saved text, and the people watching it.
// push(text): someone else saved. Setting `text` directly: someone saved, but this page has not heard yet.
function fakeServer(text) {
  const srv = { text, saves: 0, watchers: [], files: new Map(), subs: new Map(), events: [] };
  srv.push = t => { srv.text = t; srv.watchers.forEach(cb => cb(t)); };
  srv.backend = {
    get: async () => srv.text, watch: cb => { srv.watchers.push(cb); }, stop: () => { srv.watchers = []; },
    save: async update => { const t = update(srv.text); srv.saves++; srv.push(t); return t; },
    getFile: async id => srv.files.get(id) || null, putFile: async (id, b) => { srv.files.set(id, b); },
    putNotifySub: async (who, d) => { srv.subs.set(who, d); },
    putNotifyEvent: async (id, d) => { srv.events.push(d); },
  };
  return srv;
}
const edit = (text, fn) => { const m = JSON.parse(text); fn(m, id => m.sections.flatMap(x => x.claims).find(c => c.id === id)); return JSON.stringify(m); };

// ---------- tests ----------
const tests = {
  "schema: the example map is valid and the prototype format migrates": async () => {
    const ex = await fetch("../examples/attention-is-all-you-need.json").then(r => r.text());
    const m = parseMap(ex);
    eq(validate(m), [], "example map problems");
    const old = migrate({ title: "Old", thesis: "", sections: [{ id: "x", kind: "main", title: "T", purpose: "", claims: [{ id: "c1", status: "backed", text: "t", evidence: [{ src: "doi:10.1/x", note: "" }], note: "" }] }] });
    eq([old.schemaVersion, old.mode, old.sections[0].claims[0].row, old.sections[0].claims[0].from], [SCHEMA_VERSION, "plan", 0, []], "migrated fields");
    eq(validate(old), [], "migrated map problems");
    assert(validate({ ...old, sections: [{ ...old.sections[0], claims: [{ ...old.sections[0].claims[0], status: "maybe" }] }] }).length === 1, "a bad status is reported");
  },
  "merging two people's changes to a map": async () => {
    const B = JSON.parse(JSON.stringify(FIXTURE)), copyB = () => JSON.parse(JSON.stringify(B));
    const card = (S, id) => S.sections.flatMap(x => x.claims).find(c => c.id === id);
    let M = copyB(), T = copyB();
    card(M, "a").text = "A, mine"; card(T, "b").text = "B, theirs"; card(T, "a").status = "backed"; T.title = "Their title";
    let R = merge(B, M, T);
    eq([card(R, "a").text, card(R, "a").status, card(R, "b").text, R.title], ["A, mine", "backed", "B, theirs", "Their title"], "changes to different claims and fields are all kept");
    M = copyB(); T = copyB(); card(M, "a").text = "mine"; card(T, "a").text = "theirs";
    eq(card(merge(B, M, T), "a").text, "mine", "the same field changed by both: mine (the copy being saved)");
    M = copyB(); T = copyB(); M.sections[0].claims.splice(1, 1); card(T, "c").note = "why?";
    R = merge(B, M, T);
    eq(R.sections[0].claims.map(c => c.id), ["a", "c"], "a claim I deleted is gone");
    M = copyB(); T = copyB(); M.sections[0].claims.splice(2, 1); card(T, "c").note = "why?";
    eq(card(merge(B, M, T), "c")?.note, "why?", "a claim I deleted but they commented on stays");
    M = copyB(); T = copyB(); M.sections[1].claims.push(M.sections[0].claims.shift()); card(T, "a").status = "question";
    R = merge(B, M, T);
    eq([R.sections[0].claims.map(c => c.id), R.sections[1].claims.map(c => c.id), card(R, "a").status], [["b", "c"], ["d", "a"], "question"], "a claim I moved and they changed: moved and changed");
    M = copyB(); T = copyB(); M.sections.splice(1, 1); T.sections[1].claims.push({ id: "e", status: "missing", text: "New", note: "", from: [], row: 1, evidence: [] });
    R = merge(B, M, T);
    eq(R.sections.map(s => [s.id, s.claims.map(c => c.id)]), [["s1", ["a", "b", "c"]], ["s2", ["e"]]], "a section I deleted (with its claims) comes back for the claim they added to it");
    M = copyB(); T = copyB(); M.sections.reverse(); T.sections[0].claims.push({ id: "f", status: "missing", text: "F", note: "", from: [], row: 3, evidence: [] });
    R = merge(B, M, T);
    eq(R.sections.map(s => [s.id, s.claims.map(c => c.id)]), [["s2", ["d"]], ["s1", ["a", "b", "c", "f"]]], "my new order, with their new claim in it");
    M = copyB(); T = copyB();
    card(B, "b").note = "Why?"; M = copyB(); T = copyB();
    card(M, "b").replies = [{ id: "r1", note: "Mine" }]; card(T, "b").replies = [{ id: "r2", note: "Theirs" }];
    card(M, "a").evidence.push({ src: "Lab notes", note: "" }); card(T, "a").evidence.push({ src: "Raw data", note: "" });
    card(M, "c").by = [{ name: "Ann", who: "u1" }]; card(T, "c").by = [{ name: "Bob", who: "u2" }];
    R = merge(B, M, T);
    eq(card(R, "b").replies.map(r => r.note), ["Mine", "Theirs"], "replies written at once are both kept");
    eq(card(R, "a").evidence.map(e => e.src).slice(-2), ["Lab notes", "Raw data"], "sources added at once are both kept");
    eq(card(R, "c").by.map(a => a.name), ["Ann", "Bob"], "both authors are kept");
    M = copyB(); T = copyB(); card(B, "c").by = [{ name: "Ann", who: "u1" }]; M = copyB(); T = copyB();
    card(M, "c").by = []; card(T, "c").by.push({ name: "Bob", who: "u2" });
    eq(card(merge(B, M, T), "c").by.map(a => a.name), ["Bob"], "an author removed on one side, another added on the other");
    delete card(B, "b").note; delete card(B, "c").by;
    eq(merge(B, copyB(), copyB()), B, "nothing changed: the same map");
  },
  "references: links and ids are recognised": async () => {
    eq(parsePaper("https://arxiv.org/abs/1706.03762v7"), "arXiv:1706.03762", "arXiv link");
    eq(parsePaper("10.48550/arXiv.1706.03762"), "arXiv:1706.03762", "arXiv DOI");
    eq(parsePaper("https://doi.org/10.1162/neco.1997.9.8.1735"), "doi:10.1162/neco.1997.9.8.1735", "DOI link");
    eq(parsePaper("https://openalex.org/W2626778328"), "openalex:W2626778328", "OpenAlex link");
    eq(parsePaper("my lab report"), null, "free text");
  },
  "add a claim": async () => {
    await fresh();
    const before = S().sections[0].claims.length;
    $("#add-claim").click(); await frames(3);
    const list = S().sections[0].claims, c = list.at(-1);
    eq(list.length, before + 1, "claim count");
    eq(c.status, "backed", "new claims start backed (green)");
    const field = D.getElementById("ct-" + c.id);
    assert(D.activeElement === field, "the new claim's text has the cursor");
    field.textContent = "A new claim"; field.dispatchEvent(new W.Event("input", { bubbles: true }));
    eq(claim(c.id).text, "A new claim", "typed text is stored");
  },
  "change a claim's status": async () => {
    await fresh();
    const card = $('.claim[data-cid="b"]');
    card.querySelector(".stat").click(); await frames();
    eq(claim("b").status, "shaky", "after one click");
    $('.claim[data-cid="b"] .stat').click(); $('.claim[data-cid="b"] .stat').click(); $('.claim[data-cid="b"] .stat').click();
    eq(claim("b").status, "backed", "the cycle returns to backed");
  },
  "draw an arrow": async () => {
    await fresh();
    $('.claim[data-cid="c"] .num').click(); await frames();   // C will rest on…
    assert($(".linkbar"), "arrow mode is shown");
    $('.claim[data-cid="a"] .num').click(); await frames(3); // …A
    eq(claim("c").from, ["a"], "C rests on A");
    assert($$("#claims svg.arrows path:not(.head)").length === 1, "one arrow is drawn");
  },
  "drag a card beside another": async () => {
    await fresh();
    await drag($('.claim[data-cid="b"] .num'), () => { const a = $('.claim[data-cid="a"]').getBoundingClientRect(); return { x: a.right - 10, y: a.top + a.height / 2 }; });
    eq(claim("b").row, claim("a").row, "B now shares A's row");
    eq(S().sections[0].claims.map(c => c.id), ["a", "b", "c"], "reading order");
    eq(claim("c").row, 1, "rows are renumbered");
  },
  "drag a section in the list; its number follows": async () => {
    await fresh();
    await drag($('.ritem[data-sid="s2"]'), () => { const r = $('.ritem[data-sid="s1"]').getBoundingClientRect(); return { x: r.left + 20, y: r.top + 3 }; });
    eq(S().sections.map(x => [x.id, x.kind]), [["s2", "main"], ["s1", "main"]], "the appendix section is now first in the main text");
    eq([...D.querySelectorAll(".ritem[data-sid] .rlab")].map(x => x.textContent), ["1", "2"], "numbers follow the order");
    await drag($('.ritem[data-sid="s2"]'), () => { const r = $('.ritem[data-sid="s1"]').getBoundingClientRect(); return { x: r.left + 20, y: r.bottom - 3 }; });
    eq(S().sections.map(x => x.id), ["s1", "s2"], "dragged below, it comes after");
  },
  "subsections: add one, drag one in and out": async () => {
    await fresh();
    $('button.ibtn[title="Add a subsection"]').click(); await frames();
    const kid = S().sections[1];
    eq([kid.kind, kid.sub], ["main", true], "a subsection is added under §1");
    eq(D.querySelector(`.ritem[data-sid="${kid.id}"] .rlab`).textContent, "1.1", "numbered 1.1");
    // Drag the appendix section under §1, pulled to the right: it becomes subsection 1.2.
    await drag($('.ritem[data-sid="s2"]'), () => { const r = $(`.ritem[data-sid="${kid.id}"]`).getBoundingClientRect(); return { x: r.left + 120, y: r.bottom - 3 }; });
    eq([claim("c") && S().sections.find(x => x.id === "s2").sub, S().sections.find(x => x.id === "s2").kind], [true, "main"], "s2 is now a subsection in the main text");
    eq([...D.querySelectorAll(".ritem[data-sid] .rlab")].map(x => x.textContent), ["1", "1.1", "1.2"], "numbers 1, 1.1, 1.2");
    // Dragged back to the left edge, below everything: a section again.
    await drag($('.ritem[data-sid="s2"]'), () => { const r = $('.ritem[data-sid="s2"]').getBoundingClientRect(); return { x: r.left + 4, y: r.bottom - 3 }; });
    assert(!S().sections.find(x => x.id === "s2").sub, "s2 is a section again");
    eq([...D.querySelectorAll(".ritem[data-sid] .rlab")].map(x => x.textContent), ["1", "1.1", "2"], "numbers 1, 1.1, 2");
    // Deleting §1 turns its subsection into a section.
    await tick(350);   // right after a drag, a click is taken as the end of the drag
    D.querySelector('.ritem[data-sid="s1"] .rdel').click(); await frames();
    eq([...D.querySelectorAll(".ritem[data-sid] .rlab")].map(x => x.textContent), ["1", "2"], "its subsection became §1");
  },
  "+ on a row of the list: a section right after it, named there, and the page stays put": async () => {
    await fresh();
    const y = W.scrollY;
    $('.ritem[data-sid="s1"] .radd').click(); await frames();
    const sec = S().sections[1];
    eq([S().sections.length, sec.kind, !!sec.sub], [3, "main", false], "a section is added right after §1");
    const inp = $(".rname-in");
    assert(inp && W.document.activeElement === inp, "its name is being typed in the list");
    inp.value = "Second"; inp.dispatchEvent(new W.KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await frames();
    eq(S().sections[1].title, "Second", "the name is saved");
    eq(W.scrollY, y, "the page did not move");
  },
  "mark a section unsure: tinted, its comment opens, and it can be settled again": async () => {
    await fresh();
    $("button.ibtn.doubt").click(); await frames();
    eq(S().sections[0].doubt, true, "§1 is marked unsure");
    assert($(".sheet.doubt") && $('.ritem.doubt[data-sid="s1"]'), "the section and its row in the list are tinted");
    eq(W.document.activeElement && W.document.activeElement.id, "scm-s1", "its comment is open to say why");
    $("button.ibtn.doubt").click(); await frames();
    eq([!!S().sections[0].doubt, !!$(".sheet.doubt")], [false, false], "clicked again, it is settled");
  },
  "delete a section from the list, at once, and undo": async () => {
    await fresh();
    D.querySelector('.ritem[data-sid="s2"] .rdel').click(); await frames();
    eq(S().sections.map(x => x.id), ["s1"], "deleted without asking");
    W.document.querySelector(".toast button").click(); await frames();
    eq(S().sections.map(x => x.id), ["s1", "s2"], "Undo brings it back");
  },
  "a section shows its subsections as blocks: arrows, open, and they go with the subsection": async () => {
    await fresh();
    $('button.ibtn[title="Add a subsection"]').click(); await frames();
    const kid = S().sections[1];
    await tick(500);   // fresh() clicked §1 in the list: a second click on it so soon would be a double-click (rename)
    $('.ritem[data-sid="s1"]').click(); await tick(500); await frames();
    const block = $(".claim.subblock");
    assert(block, "§1 shows a block for its subsection");
    eq(block.querySelector(".num").textContent, "1.1", "the block is numbered like the subsection");
    eq([...D.querySelectorAll(".claim:not(.subblock) .num")].map(x => x.textContent), ["1", "2", "3"], "claims keep their numbers");
    eq($(".legend").textContent.includes("3 claims"), true, "the block is not counted as a claim");
    // Claim A rests on the block: click A's number, then the block's.
    D.querySelector('.claim[data-cid="a"] .num').click(); await frames();
    D.querySelector(".claim.subblock .num").click(); await frames();
    eq(S().sections[0].claims.find(c => c.id === "a").from, ["L" + kid.id], "an arrow from the block into claim A");
    D.querySelector(".claim.subblock .go").click(); await frames();
    eq(D.querySelector(".stitle").value, kid.title, "Open goes to the subsection");
    // Deleting the subsection takes its block and the arrow with it.
    D.querySelector(`.ritem[data-sid="${kid.id}"] .rdel`).click(); await frames();
    eq([S().sections[0].claims.some(c => c.link), S().sections[0].claims.find(c => c.id === "a").from], [false, []], "block and arrow are gone");
  },
  "subsection blocks stand in subsection order, not the order they were added": async () => {
    // §1 has blocks for 1.1 (x) and 1.2 (y); a new subsection z is then put first, so it is 1.1 now.
    const S = { sections: [
      { id: "p", kind: "main", claims: [
        { id: "a", row: 0, from: [], evidence: [] },
        { id: "Lx", link: "x", row: 1, from: [], evidence: [] },
        { id: "Ly", link: "y", row: 2, from: [], evidence: [] }] },
      { id: "z", kind: "main", sub: true, claims: [] },
      { id: "x", kind: "main", sub: true, claims: [] },
      { id: "y", kind: "main", sub: true, claims: [] }] };
    syncLinks(S);
    const c = S.sections[0].claims;
    eq(c.map(x => x.id), ["a", "Lz", "Lx", "Ly"], "blocks follow the subsection numbers");
    eq(c.map(x => x.row), [0, 1, 2, 3], "the first block takes the first block's place");
  },
  "tables: add one, type, move with Tab and Enter, paste cells, empty rows go, arrows, not counted": async () => {
    await fresh();
    $('.ritem[data-sid="s1"]').click(); await frames();
    $("#add-fig").click(); await frames();
    $(".figmenu .figitem").click(); await frames(); await frames();
    const t = () => S().sections[0].claims.find(c => c.fig === "table");
    assert(t(), "a table card is added");
    eq(t().cells.map(r => r.length), [3, 3, 3], "an empty 3×3 table");
    const id = t().id, cellEl = (r, k) => D.getElementById(`tc-${id}-${r}-${k}`);
    eq(D.activeElement, cellEl(0, 0), "the cursor is in the first cell");
    eq($(`.claim[data-cid="${id}"] .num`).textContent, "T1", "numbered T1");
    const type = (r, k, text) => { const el = cellEl(r, k); el.focus(); el.textContent = text; el.dispatchEvent(new W.Event("input", { bubbles: true })); };
    const key = (el, k, shift) => { const e = new W.KeyboardEvent("keydown", { key: k, shiftKey: !!shift, bubbles: true, cancelable: true }); el.dispatchEvent(e); return e; };
    type(0, 0, "Model");
    eq(t().cells[0][0], "Model", "a cell is stored as typed");
    assert(key(cellEl(0, 0), "Tab").defaultPrevented, "Tab is taken over"); await frames(); await frames();
    eq(D.activeElement, cellEl(0, 1), "Tab goes to the next cell");
    type(0, 1, "Error");
    // Cells copied from a spreadsheet fill the table from the cell they are pasted in.
    const dt = new W.DataTransfer(); dt.setData("text/plain", "DiT\t20.4°\nGATr\t1.3°\n");
    cellEl(1, 0).focus();
    cellEl(1, 0).dispatchEvent(new W.ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); await frames(); await frames();
    eq(t().cells.map(r => r.slice(0, 2)), [["Model", "Error"], ["DiT", "20.4°"], ["GATr", "1.3°"]], "pasted into the table");
    // Enter in the last row adds a row.
    key(cellEl(2, 0), "Enter"); await frames(); await frames();
    eq(t().cells.length, 4, "Enter in the last row adds a row");
    eq(D.activeElement, cellEl(3, 0), "and goes into it");
    // Leaving the table drops the empty row and the empty third column.
    D.activeElement.blur(); await tick(30); await frames();
    eq(t().cells.map(r => r.length), [2, 2, 2], "empty rows and columns are gone");
    eq(validate(JSON.parse(JSON.stringify(S()))), [], "still a valid map");
    eq($(".legend").textContent.includes("3 claims"), true, "the table is not counted as a claim");
    eq([...D.querySelectorAll(".claim:not(.figcard):not(.subblock) .num")].map(x => x.textContent), ["1", "2", "3"], "claims keep their numbers");
    // Claim A rests on the table.
    D.querySelector('.claim[data-cid="a"] .num').click(); await frames();
    D.querySelector(`.claim[data-cid="${id}"] .num`).click(); await frames();
    eq(S().sections[0].claims.find(c => c.id === "a").from, [id], "an arrow from the table into claim A");
    // Cells pasted while no field is being edited make a new table.
    D.activeElement.blur();
    const dt2 = new W.DataTransfer(); dt2.setData("text/plain", "a\tb\n1\t2");
    D.dispatchEvent(new W.ClipboardEvent("paste", { clipboardData: dt2, bubbles: true, cancelable: true })); await frames(); await frames();
    const tables = S().sections[0].claims.filter(c => c.fig === "table");
    eq([tables.length, tables[1] && tables[1].cells], [2, [["a", "b"], ["1", "2"]]], "a pasted grid becomes a new table");
    eq($(`.claim[data-cid="${tables[1].id}"] .num`).textContent, "T2", "numbered T2");
  },
  "a table drawn as a chart: bars, lines, dots, back to the table": async () => {
    await fresh();
    $('.ritem[data-sid="s1"]').click(); await frames();
    D.activeElement && D.activeElement.blur && D.activeElement.blur();
    const dt = new W.DataTransfer(); dt.setData("text/plain", "Model\tError\tParams\nDiT\t20.4°\t1,200\nGATr\t1.3°\t900\n");
    D.dispatchEvent(new W.ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); await frames(); await frames();
    const t = () => S().sections[0].claims.find(c => c.fig === "table"), id = t().id;
    D.activeElement.blur(); await tick(30); await frames();
    D.getElementById("fview-" + id).click(); await frames();
    eq(t().view, "chart", "stored as shown as a chart");
    const card = () => $(`.claim[data-cid="${id}"]`);
    assert(!card().querySelector(".ftable") && card().querySelector(".fchart-svg"), "the chart is drawn in place of the cells");
    eq([...card().querySelectorAll(".flegend span")].map(x => x.textContent), ["Error", "Params"], "one series per column of numbers, named by its header");
    eq(card().querySelectorAll(".fchart-svg .bar").length, 4, "bars by default: 2 rows × 2 series");
    eq([...card().querySelectorAll(".fchart-svg .xl")].map(x => x.textContent), ["DiT", "GATr"], "the first column names the rows");
    card().querySelector(".fchart-svg .hit").dispatchEvent(new W.PointerEvent("pointermove", { bubbles: true, clientX: 100, clientY: 100 }));
    assert(D.querySelector(".ctip.on") && D.querySelector(".ctip").textContent.includes("20.4°") && D.querySelector(".ctip").textContent.includes("1,200"), "hovering a row shows its values as written");
    [...card().querySelectorAll(".fkinds button")].find(b => b.textContent === "Lines").click(); await frames();
    eq([t().chart, card().querySelectorAll(".fchart-svg .line").length], ["line", 2], "lines: one per series");
    [...card().querySelectorAll(".fkinds button")].find(b => b.textContent === "Dots").click(); await frames();
    eq([t().chart, card().querySelectorAll(".fchart-svg .line").length, card().querySelectorAll(".fchart-svg .dot").length], ["dot", 0, 4], "dots only");
    eq(validate(JSON.parse(JSON.stringify(S()))), [], "still a valid map");
    D.getElementById("ftable-" + id).click(); await frames();
    eq([t().view, t().chart], [undefined, "dot"], "back to the table, keeping the kind of chart");
    assert(card().querySelector(".ftable"), "the cells are shown again");
  },
  "photos: dropped into a claim or between cards, dragged out and in, carried by an export": async () => {
    await fresh();
    // A big picture, made here: 2600×1300.
    const cv = D.createElement("canvas"); cv.width = 2600; cv.height = 1300; cv.getContext("2d").fillRect(0, 0, 50, 50);
    const file = new W.File([await new Promise(ok => cv.toBlob(ok, "image/png"))], "shot.png", { type: "image/png" });
    const dropAt = async (x, y) => {
      const dt = new W.DataTransfer(); dt.items.add(file);
      for (const t of ["dragover", "drop"]) D.elementFromPoint(x, y).dispatchEvent(new W.DragEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }));
      for (let i = 0; i < 100 && !$(".toast") ; i++) await tick(10);
      for (let i = 0; i < 200 && $(".toast"); i++) await tick(20);
      await frames();
    };
    $('.claim[data-cid="b"]').scrollIntoView({ block: "center" }); await frames();
    let p = center($('.claim[data-cid="b"]')); await dropAt(p.x, p.y);
    eq(claim("b").images?.length, 1, "dropped onto claim B: the photo is inside it");
    const ph = claim("b").images[0];
    eq([ph.w, ph.h, !!ph.thumb], [2000, 1000, true], "shrunk to 2000 px on its long side, with a small copy for the card");
    assert(!JSON.stringify(S()).includes("data:"), "the map holds the photo's id, not the picture");
    await tick(100);
    eq($('.claim[data-cid="b"] .cimg img').naturalWidth, 800, "the card shows the small copy");
    // Out of the claim, below the last card: a card of its own, numbered F1.
    await drag($('.claim[data-cid="b"] .cimgpic'), () => { const r = $$("#claims > .row").at(-1).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom + 14 }; });
    const card = () => S().sections[0].claims.find(c => c.fig === "image");
    assert(card() && !claim("b").images, "dragged out: a photo card, and claim B has none left");
    eq([card().row, S().sections[0].claims.at(-1) === card(), $(`.claim[data-cid="${card().id}"] .num`).textContent], [3, true, "F1"], "on its own line at the end, as F1");
    // The card by its picture onto claim A: inside A again.
    const id = card().id;
    await drag($(`.claim[data-cid="${id}"] .fpic`), () => center($('.claim[data-cid="a"]')));
    assert(!card() && claim("a").images?.length === 1 && claim("a").images[0].src === ph.src, "the card went into claim A");
    eq(validate(JSON.parse(JSON.stringify(S()))), [], "still a valid map");
    // Export carries the picture; import brings it back.
    const text = ac.exportText(S(), await ac.packBlobs(S())), ex = JSON.parse(text);
    assert(ex.files && ex.files[ph.src]?.startsWith("data:image/") && ex.files[ph.thumb]?.startsWith("data:image/"), "the exported file holds the picture and its small copy");
    const back = ac.importText(text); await tick(200); await frames();
    assert(back && !S().files && claim("a").images[0].src === ph.src, "imported: the map points at the same picture");
    // Starting again keeps the files the maps use (the cleanup at start-up lets go only of unused ones).
    await loadApp(); ac.openMap(back); await frames();
    const im = $('.claim[data-cid="a"] .cimg img');
    for (let i = 0; i < 100 && !im.src && !im.classList.contains("gone"); i++) await tick(20);
    const w = await new Promise(ok => { const x = new W.Image(); x.loading = "eager"; x.onload = () => ok(x.naturalWidth); x.onerror = () => ok(0); x.src = im.src || "about:blank"; });
    eq(w, 800, "after a restart the photo is still there");
    // Nothing of the drawing editor is loaded until a drawing is opened.
    assert(!W.performance.getEntriesByType("resource").some(e => /excalidraw/i.test(e.name)), "the drawing editor is not loaded with the page");
  },
  "photos in a claim: larger, resized by the corner grip (the card grows), reordered by dragging": async () => {
    await fresh();
    const pic = async (w, hh, color) => {
      const cv = D.createElement("canvas"); cv.width = w; cv.height = hh; const g = cv.getContext("2d"); g.fillStyle = color; g.fillRect(0, 0, w, hh);
      return new W.File([await new Promise(ok => cv.toBlob(ok, "image/png"))], color + ".png", { type: "image/png" });
    };
    const files = [await pic(600, 400, "red"), await pic(500, 500, "blue")];
    $('.claim[data-cid="b"]').scrollIntoView({ block: "center" }); await frames();
    const p = center($('.claim[data-cid="b"]')), dt = new W.DataTransfer(); files.forEach(f => dt.items.add(f));
    for (const t of ["dragover", "drop"]) D.elementFromPoint(p.x, p.y).dispatchEvent(new W.DragEvent(t, { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, dataTransfer: dt }));
    for (let i = 0; i < 200 && !(claim("b").images?.length === 2); i++) await tick(20);
    await frames();
    const imgs = () => $$('.claim[data-cid="b"] .cimg img');
    eq(imgs().map(x => Math.round(x.getBoundingClientRect().width)), [300, 300], "shown 300 px wide, not as small thumbnails");
    // The grip: 120 px wider, and the card grows with it.
    const card = $('.claim[data-cid="b"]'), h0 = card.getBoundingClientRect().height;
    const grip = $('.claim[data-cid="b"] .cimg .pgrip'), g = center(grip);
    await drag(grip, () => ({ x: g.x + 120, y: g.y }));
    eq(claim("b").images[0].dw, 420, "dragging the grip 120 px to the right: 420 px wide, kept with the photo");
    eq(Math.round(imgs()[0].getBoundingClientRect().width), 420, "and drawn that wide");
    assert($('.claim[data-cid="b"]').getBoundingClientRect().height > h0 + 50, "the card grew with the photo");
    assert(!$(".lightbox"), "resizing does not open the large view");
    $('.claim[data-cid="b"] .cimg .pgrip').dispatchEvent(new W.MouseEvent("dblclick", { bubbles: true })); await frames();
    assert(!("dw" in claim("b").images[0]), "a double-click gives it back its usual size");
    // Drag the second photo before the first.
    const first = claim("b").images[0].src;
    await drag($$('.claim[data-cid="b"] .cimgpic')[1], () => { const r = $$('.claim[data-cid="b"] .cimg')[0].getBoundingClientRect(); return { x: r.left + 10, y: r.top + r.height / 2 }; });
    eq([claim("b").images.length, claim("b").images[1].src], [2, first], "dragged before the first: the two swap places, both still in claim B");
    eq(validate(JSON.parse(JSON.stringify(S()))), [], "still a valid map");
  },
  "a drawing is resized by its corner grip; its card grows past its share of the row": async () => {
    await fresh();
    const m = JSON.parse(JSON.stringify(S())), sec = m.sections[0];
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"><rect width="400" height="100" fill="#ccc"/></svg>';
    sec.claims.push({ id: "dr", fig: "draw", from: [], evidence: [], row: 0, src: "bdrawtest1", w: 400, h: 100 });
    ac.importText(ac.exportText(m, { bdrawtest1: "data:image/svg+xml;base64," + W.btoa(svg) })); await tick(200); await frames();
    const card = () => $('.claim[data-cid="dr"]'), pic = () => $('.claim[data-cid="dr"] .fpic img');
    card().scrollIntoView({ block: "center" }); await frames();
    const w0 = card().getBoundingClientRect().width, row = card().closest(".row").getBoundingClientRect().width;
    assert(w0 < row * 0.7, "it starts sharing its row with the claims beside it");
    const grip = $('.claim[data-cid="dr"] .pgrip'), g = center(grip), pw = pic().getBoundingClientRect().width;
    await drag(grip, () => ({ x: g.x + 200, y: g.y }));
    const dw = S().sections[0].claims.find(c => c.id === "dr").dw;
    eq(dw, Math.round(pw + 200), "dragging the grip 200 px to the right: that much wider, kept with the drawing");
    eq(Math.round(pic().getBoundingClientRect().width), dw, "and drawn that wide");
    assert(card().getBoundingClientRect().width > w0 + 150, "the card grew, its neighbours made room");
    assert(!$(".drawpad"), "resizing does not open the drawing editor");
    await drag($('.claim[data-cid="dr"] .pgrip'), () => ({ x: W.innerWidth + 500, y: g.y }));
    assert(card().getBoundingClientRect().width <= row + 1, "no wider than the row");
    assert(/as wide as the section/.test($(".toast")?.textContent || ""), "dragged past the edge: a note says why it stops, and how to see it larger");
    $('.claim[data-cid="dr"] .penl').click(); await frames();
    const lb = $(".lightbox.drawing img");
    assert(lb && lb.getBoundingClientRect().width > row, "⤢ shows the drawing large, wider than the section");
    $(".lightbox").click(); await frames();
    assert(!$(".lightbox") && !$(".drawpad"), "a click closes it, without opening the editor");
    $('.claim[data-cid="dr"] .pgrip').dispatchEvent(new W.MouseEvent("dblclick", { bubbles: true })); await frames();
    assert(!("dw" in S().sections[0].claims.find(c => c.id === "dr")) && Math.abs(card().getBoundingClientRect().width - w0) < 2, "a double-click gives it back its usual size");
    eq(validate(JSON.parse(JSON.stringify(S()))), [], "still a valid map");
  },
  "tables fold away under ▸ and open again": async () => {
    await fresh();
    $("#add-fig").click(); await frames();
    $(".figmenu .figitem").click(); await frames(); await frames();
    const t = () => S().sections[0].claims.find(c => c.fig === "table"), card = () => $(`.claim[data-cid="${t().id}"]`);
    const h0 = card().getBoundingClientRect().height;
    card().querySelector(".ffold").click(); await frames();
    eq([t().fold, !!card().querySelector(".ftable"), card().querySelector(".ffold").getAttribute("aria-expanded")], [true, false, "false"], "folded: the cells are hidden");
    assert(card().getBoundingClientRect().height < h0 - 40, "the card is down to one line");
    card().querySelector(".ffold").click(); await frames();
    eq([t().fold, !!card().querySelector(".ftable")], [undefined, true], "opened again");
    // A name beside ▾: folded, the card shows just that, on one line no wider than the card.
    const w0 = card().getBoundingClientRect().width, nm = card().querySelector(".fname");
    nm.innerHTML = "<b>Pascal3D+</b> results " + "with a very long explanation ".repeat(12); nm.dispatchEvent(new W.Event("input", { bubbles: true }));
    eq([t().name.startsWith("Pascal3D+ results"), t().nameHtml.startsWith("<b>Pascal3D+</b> results")], [true, true], "the name is kept with the table, bold and all");
    // Enter leaves the name (it is one line).
    nm.focus(); const en = new W.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }); nm.dispatchEvent(en);
    assert(en.defaultPrevented && D.activeElement !== nm && !t().nameHtml.includes("<br>"), "Enter leaves the field without a new line");
    // Aa: normal → large → larger → normal.
    card().querySelector(".fsize").click(); await frames(); card().querySelector(".fsize").click(); await frames();
    eq([t().nameSize, card().querySelector(".fname").classList.contains("fs2")], [2, true], "Aa twice: larger");
    card().querySelector(".ffold").click(); await frames();
    eq([card().querySelector(".fsum").textContent.replace(/\s+/g, " ").trim(), !!card().querySelector(".fsum b"), card().querySelector(".fsum").classList.contains("fs2")], [t().name, true, true], "folded: only the name shows, bold and larger");
    assert(Math.abs(card().getBoundingClientRect().width - w0) < 2, "a long name does not make the card wider");
    card().querySelector(".ffold").click(); await frames();
    card().querySelector(".fsize").click(); await frames();
    eq([card().querySelector(".fname").innerHTML, "nameSize" in t()], [t().nameHtml, false], "opened: the name is in its field; Aa again: normal size");
  },
  "a table gets a status and a comment, and still is not counted as a claim": async () => {
    await fresh();
    const legend = $(".legend").textContent;
    $("#add-fig").click(); await frames();
    $(".figmenu .figitem").click(); await frames(); await frames();
    const t = () => S().sections[0].claims.find(c => c.fig === "table"), card = () => $(`.claim[data-cid="${t().id}"]`);
    eq([t().mark, card().querySelector(".fmeta .stat").textContent], [undefined, "status"], "no status at first");
    for (const want of ["backed", "shaky", "missing", "question"]) { card().querySelector(".fmeta .stat").click(); await frames(); eq(t().mark, want, "click: " + want); }
    eq(card().querySelector(".num").dataset.s, "question", "the number circle takes the colour");
    card().querySelector(".fmeta .stat").click(); await frames();
    assert(!("mark" in t()) && !card().querySelector(".num").dataset.s, "and around to no status again");
    card().querySelector(".fmeta .stat").click(); await frames();
    card().querySelector(".fmeta .cadd").click(); await frames();
    const f = D.getElementById("cm-" + t().id); typeIn(f, "why do we need to fix that?"); f.dispatchEvent(new W.InputEvent("input", { bubbles: true })); await frames();
    eq(t().note, "why do we need to fix that?", "the comment is kept with the table");
    eq($(".legend").textContent, legend, "the claim counts did not change");
    eq(validate(JSON.parse(JSON.stringify(S()))), [], "still a valid map");
  },
  "double-click a section's name in the list to rename it": async () => {
    await fresh();
    $('.ritem[data-sid="s2"]').click(); await frames();
    $('.ritem[data-sid="s2"]').click(); await frames();
    const inp = $('.ritem[data-sid="s2"] .rname-in');
    assert(inp && D.activeElement === inp, "the name became a focused text field");
    inp.value = "Proofs"; inp.setSelectionRange(6, 6);
    // Space types a space and keeps the field (the row is a button, which Space would press).
    const sp = new W.KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    inp.dispatchEvent(sp); $('.ritem[data-sid="s2"]').click(); await frames();
    assert(sp.defaultPrevented && $(".rname-in") === inp && inp.value === "Proofs ", "a space is typed and the renaming goes on");
    inp.value += "B";
    inp.dispatchEvent(new W.KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await frames();
    eq(S().sections.find(x => x.id === "s2").title, "Proofs B", "renamed");
    eq($('.ritem[data-sid="s2"] .rname').textContent, "Proofs B", "the list shows the new name");
    // Two single clicks far apart only select.
    $('.ritem[data-sid="s1"]').click(); await tick(500); $('.ritem[data-sid="s1"]').click(); await frames();
    assert(!$(".rname-in"), "slow clicks do not rename");
  },
  "a formula keeps its source in the text": async () => {
    await fresh();
    const f = D.getElementById("ct-b"); f.focus();
    const r = D.createRange(); r.selectNodeContents(f); r.collapse(false); W.getSelection().removeAllRanges(); W.getSelection().addRange(r);
    for (const ch of " $x^2$") D.execCommand("insertText", false, ch);
    await frames();
    assert(f.querySelector(".mx"), "the formula is drawn as a tag");
    eq(claim("b").text, "Claim B $x^2$", "the text keeps the formula's source");
    eq(claim("b").html, "Claim B $x^2$", "and so does the formatted text");
  },
  "add a reference": async () => {
    await fresh();
    const inp = D.getElementById("ev-b");
    inp.focus(); inp.value = "https://arxiv.org/abs/1706.03762";
    inp.dispatchEvent(new W.Event("input", { bubbles: true }));
    inp.dispatchEvent(new W.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await tick(50); await frames();
    eq(claim("b").evidence.map(e => e.src), ["arXiv:1706.03762"], "the source is added");
    for (let i = 0; i < 50 && !claim("b").evidence[0].meta; i++) await tick(20);
    eq(claim("b").evidence[0].meta?.title, "Attention Is All You Need", "details are filled in from OpenAlex");
    D.getElementById("ev-b").value = "Lab notes · raw data";
    D.getElementById("ev-b").dispatchEvent(new W.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await frames();
    eq(claim("b").evidence[1], { src: "Lab notes", note: "raw data" }, "a free-text source with a note");
  },
  "add your own idea with Shift+Enter, with a venue": async () => {
    await fresh();
    const inp = D.getElementById("ev-b");
    inp.focus(); inp.value = "Equivariant flows beat histograms";
    inp.dispatchEvent(new W.Event("input", { bubbles: true })); await frames();
    assert($(".sugg.on .sg-idea"), "the list offers to add it as my own idea");
    inp.dispatchEvent(new W.KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true })); await frames();
    eq(claim("b").evidence, [{ src: "Equivariant flows beat histograms", note: "", idea: true }], "added as an idea, no paper looked up");
    const chip = $('.claim[data-cid="b"] .cite.idea');
    assert(chip && chip.querySelector(".cite-mark").textContent === "idea", "shown as a chip with an idea badge");
    chip.querySelector(".cite-mark").click(); await frames();
    const v = $('.claim[data-cid="b"] .venue-in'); v.value = "ICML";
    v.dispatchEvent(new W.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await frames();
    eq(claim("b").evidence[0].venue, "ICML", "the venue is saved");
    eq($('.claim[data-cid="b"] .cite.idea .cite-mark').textContent, "ICML", "and shown as the badge");
    // Plain Enter on short text still adds a text source, as before.
    inp.focus(); inp.value = "Lab notes";
    inp.dispatchEvent(new W.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await frames();
    eq(claim("b").evidence[1], { src: "Lab notes", note: "" }, "plain Enter: a text source, not an idea");
  },
  "the same paper twice on one claim": async () => {
    await fresh();
    const inp = D.getElementById("ev-a"); inp.focus(); inp.value = "arXiv:1409.0473";
    inp.dispatchEvent(new W.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await frames();
    eq(claim("a").evidence.filter(e => e.src === "arXiv:1409.0473").length, 2, "added a second time");
    eq($$('.claim[data-cid="a"] .cite[data-src="arXiv:1409.0473"]').length, 2, "two chips");
    // Colouring one leaves the other as it was.
    await tick(800);   // the page scrolls back to the "+" field, and scrolling closes the palette
    $$('.claim[data-cid="a"] .cite[data-src="arXiv:1409.0473"]')[1].querySelector(".cite-color").click(); await frames();
    $('.palette .pal[aria-label="green"]').click(); await frames();
    eq(claim("a").evidence.filter(e => e.src === "arXiv:1409.0473").map(e => e.color), [undefined, "green"], "only the second is green");
  },
  "drag a reference to reorder it and onto another claim": async () => {
    await fresh();
    const chips = () => $$('.claim[data-cid="a"] .cites .cite');
    await drag(chips()[1], () => { const f = center(chips()[0]); return { x: f.x, y: f.r.top + 2 }; });
    eq(claim("a").evidence.map(e => e.src), ["arXiv:1412.6980", "arXiv:1409.0473"], "order after the reorder");
    await drag(chips()[0], () => center($('.claim[data-cid="c"] .ctext')));
    eq(claim("a").evidence.map(e => e.src), ["arXiv:1409.0473"], "A keeps one source");
    eq(claim("c").evidence.map(e => e.src), ["arXiv:1412.6980"], "C got the moved source");
  },
  "comment on a claim": async () => {
    await fresh();
    const box = () => $('.claim[data-cid="b"] .comment'), add = () => $('.claim[data-cid="b"] .cadd');
    assert(box().hidden && !add().hidden, "no comment yet: the box is hidden and the button shows");
    add().click(); await frames();
    const field = D.getElementById("cm-b");
    assert(!box().hidden && D.activeElement === field, "the box opens with the cursor in it");
    field.blur(); await frames();
    assert(box().hidden && claim("b").note === "", "left empty, it closes again");
    add().click(); typeIn(field, "Is this on the same data?"); field.blur(); await frames();
    eq(claim("b").note, "Is this on the same data?", "the comment is stored");
    assert(!box().hidden, "a comment stays visible");
    assert($$(".queue .qcomment").some(x => x.textContent.includes("same data")), "the Gaps list shows it under Comments");
    $('.claim[data-cid="b"] .cdel').click(); await frames();
    eq(claim("b").note, "", "deleted");
  },
  "comments and replies are signed with their writer's name; only the writer can edit them": async () => {
    await fresh();
    ac.local.setPref("me", { name: "", who: "u-ann" }); ac.act(() => {}); await frames();
    const q = sel => $('.claim[data-cid="b"] ' + sel), qq = sel => $$('.claim[data-cid="b"] ' + sel);
    q(".cadd").click(); await frames();
    const name = q(".centry input.cby-name");
    assert(name && D.activeElement === name, "no name yet: a new comment asks for one first");
    name.value = "Ann"; name.dispatchEvent(new W.Event("change", { bubbles: true }));
    const field = D.getElementById("cm-b");
    typeIn(field, "Same data?"); field.blur(); await frames();
    eq([claim("b").noteBy.name, claim("b").noteBy.who], ["Ann", "u-ann"], "the comment is signed");
    q(".creply").click(); await frames();
    let rf = qq(".centry.reply .cfield").at(-1);
    assert(rf && D.activeElement === rf, "the name is known: a reply opens with the cursor in its text");
    rf.blur(); await frames();
    assert(!qq(".centry.reply").length && !claim("b").replies, "a reply left empty disappears");
    q(".creply").click(); await frames();
    rf = qq(".centry.reply .cfield").at(-1); typeIn(rf, "Yes, the same split"); rf.blur(); await frames();
    eq(claim("b").replies.map(r => [r.note, r.noteBy.name]), [["Yes, the same split", "Ann"]], "the reply is signed too");
    // Someone else opens the map.
    ac.local.setPref("me", { name: "Bob", who: "u-bob" });
    ac.act(() => {}); await frames();
    eq(D.getElementById("cm-b").contentEditable, "false", "someone else's comment cannot be edited");
    eq(q(".cby-name").textContent, "Ann", "it shows who wrote it");
    q(".creply").click(); await frames();
    rf = qq(".centry.reply .cfield").at(-1); typeIn(rf, "Then say so"); rf.blur(); await frames();
    eq(claim("b").replies.map(r => r.noteBy.name), ["Ann", "Bob"], "each reply has its own writer");
    assert($$(".queue .qcomment").some(x => x.textContent.includes("Ann: Same data? · 2 replies")), "the Gaps list says who wrote it and how many replies");
    assert(outlineText(ac.store.S).includes("  - comment (Ann): Same data?\n  - reply (Ann): Yes, the same split\n  - reply (Bob): Then say so"), "the outline names the writers");
    eq(validate(ac.store.S), [], "the map is still valid");
    // Bob renames himself: his reply follows, Ann's comment does not.
    const mine = qq("input.cby-name").at(-1);
    mine.value = "Robert"; mine.dispatchEvent(new W.Event("change", { bubbles: true }));
    eq([claim("b").noteBy.name, ...claim("b").replies.map(r => r.noteBy.name)], ["Ann", "Ann", "Robert"], "a new name goes on your own comments only");
    // Deleting the comment that starts the thread: the first reply starts it now.
    q(".cdel").click(); await frames();
    eq([claim("b").note, claim("b").noteBy.name, claim("b").replies.length], ["Yes, the same split", "Ann", 1], "the first reply moves up");
  },
  "a claim lists everyone who wrote or edited its text": async () => {
    await fresh();
    const text = () => D.getElementById("ct-b"), line = () => $('.claim[data-cid="b"] .cauthors');
    const write = t => { text().focus(); text().textContent = t; text().dispatchEvent(new W.Event("input", { bubbles: true })); };
    assert(line().hidden && !claim("b").by, "no authors known yet");
    write("Claim B, reworded"); text().blur(); await frames();
    eq(claim("b").by, [{ name: "Tess", who: "u-tess" }], "the writer is its author");
    assert(!line().hidden && line().querySelector("input.cby-name").value === "Tess", "shown on the card, your own name can be changed there");
    ac.local.setPref("me", { name: "Bob", who: "u-bob" }); ac.act(() => {}); await frames();
    write("Claim B, reworded again"); text().blur();
    write("Claim B, once more"); text().blur(); await frames();
    eq(claim("b").by.map(a => a.name), ["Tess", "Bob"], "an editor is added once, after the first writer");
    eq(line().textContent.replace(/\s+/g, ""), "Tess·", "someone else's name is plain text, yours a field");
    assert(outlineText(ac.store.S).includes("  - by Tess, Bob"), "the outline names them");
    eq(validate(ac.store.S), [], "the map is still valid");
    write("Claim B, reworded"); text().blur(); await frames();
    eq(claim("b").by.map(a => a.name), ["Tess"], "Bob puts the text back as he found it: he is no longer an author");
    write(""); write("New text"); text().blur(); await frames();
    eq(claim("b").by.map(a => a.name), ["Bob"], "the text emptied and written anew: only the new writer");
  },
  "@ mentions a paper in a claim's text too": async () => {
    await fresh();
    const field = D.getElementById("ct-b");
    typeIn(field, "Claim B, as in @Paper Two");
    assert($$(".sugg.on .sg-item").length >= 1, "the paper list opens in the claim text");
    field.dispatchEvent(new W.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await frames();
    const html = claim("b").html;
    assert(/<span class="mention" data-src="arXiv:1412\.6980" data-title="Paper Two">Paper Two<\/span>/.test(html), "the claim keeps the mention: " + html);
    assert(!claim("b").text.includes("@"), "the plain text shows the paper's name");
    // Typing with the cursor at the end of the tag's name, or just after the tag, goes after the tag.
    const type = (node, off, data) => {
      const r = D.createRange(); r.setStart(node, off); r.collapse(true); const sl = W.getSelection(); sl.removeAllRanges(); sl.addRange(r);
      const e = new W.InputEvent("beforeinput", { inputType: "insertText", data, bubbles: true, cancelable: true });
      field.dispatchEvent(e); return e.defaultPrevented;
    };
    let tag = field.querySelector(".mention");
    assert(type(tag.firstChild, tag.firstChild.length, " is good"), "typing at the end of the name is taken over");
    tag = field.querySelector(".mention");
    eq(tag.textContent, "Paper Two", "the tag keeps only the name");
    assert(/Paper Two<\/span> is good/.test(claim("b").html), "the text went after the tag: " + claim("b").html);
    const at = [...field.childNodes].indexOf(tag) + 1;
    assert(type(field, at, "!"), "typing just after the tag is taken over");
    eq(field.querySelector(".mention").textContent, "Paper Two", "still only the name");
    // Clicking the name edits it: typing at its end now lengthens the name, until Enter finishes.
    tag = field.querySelector(".mention");
    tag.dispatchEvent(new W.MouseEvent("click", { bubbles: true }));
    assert(tag.classList.contains("editing"), "a clicked tag is being edited");
    assert(type(tag.firstChild, tag.firstChild.length, " B"), "typing at the end of a name being edited is taken over");
    eq(field.querySelector(".mention").textContent.replace(/\u00a0/g, " "), "Paper Two B", "the name grew");
    const enter = new W.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    field.dispatchEvent(enter);
    assert(!tag.classList.contains("editing") && !field.querySelector("br"), "Enter finishes editing, without a line break");
    assert(type(field, [...field.childNodes].indexOf(tag) + 1, "?"), "typing after it is taken over");
    eq(field.querySelector(".mention").textContent.replace(/\u00a0/g, " "), "Paper Two B", "and goes after the tag");
    assert(/>Paper Two B<\/span>\?/.test(claim("b").html), "stored with the new name: " + claim("b").html);
    eq(validate(JSON.parse(JSON.stringify(S()))), [], "still a valid map");
  },
  "comment on the structure, with @ links to sections": async () => {
    await fresh();
    $('.ritem[data-sid="s1"]').click(); await frames();
    $(".purposebox .cadd").click(); await frames();
    const field = D.getElementById("scm-s1");
    assert(field && D.activeElement === field, "the structure comment opens under the Point");
    typeIn(field, "Merge into @");
    eq($$(".sugg.on .sg-item").slice(0, 2).map(x => x.querySelector(".sg-title").textContent), ["§1 First", "A Second"], "a bare @ lists the sections first");
    typeIn(field, "Merge into @Sec");
    field.dispatchEvent(new W.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await frames();
    const sec = S().sections[0];
    eq([sec.note, sec.noteRefs], ["Merge into @A Second", [{ src: "sec:s2", at: "A Second" }]], "stored on the section");
    eq(validate(JSON.parse(JSON.stringify(S()))), [], "still a valid map");
    field.blur(); await frames();
    assert($('.ritem[data-sid="s1"] .rname.noted'), "the section's name is underlined in the list");
    assert($$(".queue .qcomment").some(x => x.textContent.includes("Merge into")), "the Gaps list shows it under Comments");
    D.querySelector("#scm-s1 .mention.secref").click(); await frames();
    eq(D.querySelector(".stitle").value, "Second", "clicking the section's tag opens it");
  },
  "mention a paper with @, rename it in place, call it by that name later": async () => {
    await fresh();
    $('.claim[data-cid="b"] .cadd').click(); await frames();
    const field = D.getElementById("cm-b");
    typeIn(field, "Compare with @");
    assert($$(".sugg.on .sg-item").length === 2, "a bare @ lists the papers on the map");
    typeIn(field, "Compare with @Paper Two");
    field.dispatchEvent(new W.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await frames();
    const tag = field.querySelector(".mention");
    assert(tag && tag.textContent === "Paper Two", "the mention is a tag in the editor, named after the paper");
    eq(claim("b").note, "Compare with @Paper Two", "stored as text");
    eq(claim("b").noteRefs.map(r => [r.src, r.at]), [["arXiv:1412.6980", "Paper Two"]], "the paper is kept with the comment");
    eq(validate(JSON.parse(JSON.stringify(S()))), [], "a map with a mention is valid");
    // Rename inside the tag.
    tag.firstChild.data = "Paper 2"; field.dispatchEvent(new W.Event("input", { bubbles: true }));
    eq(claim("b").note, "Compare with @Paper 2", "the new name is in the text");
    eq(claim("b").noteRefs[0].at, "Paper 2", "and on the mention");
    field.blur(); await frames();
    // Later, on another claim, the paper is found by that name and mentioned under it.
    $('.claim[data-cid="c"] .cadd').click(); await frames();
    const f2 = D.getElementById("cm-c");
    typeIn(f2, "See @Paper 2");
    const row = $(".sugg.on .sg-item");
    assert(row && row.textContent.includes("Paper 2") && row.textContent.includes("Paper Two"), "the name finds the paper");
    f2.dispatchEvent(new W.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await frames();
    eq(claim("c").noteRefs.map(r => [r.src, r.at]), [["arXiv:1412.6980", "Paper 2"]], "mentioned under that name");
    // Emptying the tag drops the mention.
    field.querySelector(".mention").firstChild.data = ""; field.dispatchEvent(new W.Event("input", { bubbles: true }));
    assert(!claim("b").noteRefs, "an emptied mention is dropped");
  },
  "the format bar shows the chosen colour": async () => {
    await fresh();
    const field = D.getElementById("ct-b");
    const pick = () => { const r = D.createRange(); r.selectNodeContents(field); const sl = W.getSelection(); sl.empty(); sl.addRange(r); D.dispatchEvent(new W.Event("selectionchange")); };
    field.focus(); pick(); await frames();
    const pressed = () => $$(".fmtbar [data-tc][aria-pressed=true], .fmtbar [data-hc][aria-pressed=true]").map(b => b.dataset.tc || b.dataset.hc);
    eq(pressed(), [], "no colour chosen: nothing is marked, not even the default");
    $('.fmtbar [data-hc="yellow"]').click(); await frames();
    eq(pressed(), ["yellow"], "after choosing yellow, yellow is marked");
    $('.fmtbar [data-tc="red"]').click(); await frames();
    eq(pressed().sort(), ["red", "yellow"], "text colour and highlight both");
    field.blur(); field.innerHTML = '<span class="hc-green">Claim B</span>'; field.focus(); pick(); await frames();
    eq(pressed(), ["green"], "a stored highlight is marked too");
  },
  "a colour covers only its text and toggles off": async () => {
    await fresh();
    const field = D.getElementById("ct-b"), sl = W.getSelection();
    const select = (node, a, z) => { const r = D.createRange(); r.setStart(node, a); r.setEnd(node, z); sl.empty(); sl.addRange(r); D.dispatchEvent(new W.Event("selectionchange")); };
    field.focus();
    // Clicking yellow twice leaves no yellow.
    select(field.firstChild, 0, field.firstChild.length); await frames();
    $('.fmtbar [data-hc="yellow"]').click(); await frames();
    assert(claim("b").html.includes("hc-yellow"), "yellow applied");
    $('.fmtbar [data-hc="yellow"]').click(); await frames();
    assert(!claim("b").html.includes("hc-yellow") && claim("b").text === "Claim B", "yellow taken off again: " + claim("b").html);
    // Taking a colour off part of a coloured span keeps it before and after.
    field.blur(); field.innerHTML = '<span class="tc-red">abcdef</span>'; field.focus();
    select(field.querySelector("span").firstChild, 2, 4); await frames();
    $('.fmtbar [data-tc="red"]').click(); await frames();
    eq(claim("b").html, '<span class="tc-red">ab</span>cd<span class="tc-red">ef</span>', "only the selection loses red");
    // Typing at the end of coloured text types plain text.
    field.blur(); field.innerHTML = 'x <span class="hc-pink">pink</span>'; field.focus();
    const t = field.querySelector("span").firstChild; sl.collapse(t, t.length);
    const ev = new W.InputEvent("beforeinput", { inputType: "insertText", data: "Z", bubbles: true, cancelable: true });
    if (field.dispatchEvent(ev)) D.execCommand("insertText", false, "Z");
    eq(claim("b").html, 'x <span class="hc-pink">pink</span>Z', "new text is outside the highlight");
  },
  "colour a reference chip": async () => {
    await fresh();
    $('.claim[data-cid="a"] .cite[data-src="arXiv:1409.0473"] .cite-color').click(); await frames();
    $('.palette .pal[aria-label="teal"]').click(); await frames();
    eq(claim("a").evidence[0].color, "teal", "the paper has the colour");
    assert($('.claim[data-cid="a"] .cite[data-src="arXiv:1409.0473"]').dataset.g === "teal", "the chip shows it");
    // The same paper on another claim keeps its own colour.
    const inp = D.getElementById("ev-b"); inp.focus(); inp.value = "Paper One";
    inp.dispatchEvent(new W.Event("input", { bubbles: true }));
    inp.dispatchEvent(new W.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await frames();
    eq(claim("b").evidence[0]?.src, "arXiv:1409.0473", "the paper is added");
    assert(!claim("b").evidence[0].color, "without the other chip's colour");
    await tick(800);   // the page scrolls back to the "+" field, and scrolling closes the palette
    $('.claim[data-cid="b"] .cite .cite-color').click(); await frames();
    $('.palette .pal[aria-label="pink"]').click(); await frames();
    eq([claim("a").evidence[0].color, claim("b").evidence[0].color], ["teal", "pink"], "each chip has its own colour");
    $('.claim[data-cid="a"] .cite[data-src="arXiv:1409.0473"] .cite-color').click(); await frames();
    $(".palette .pal.none").click(); await frames();
    eq([claim("a").evidence[0].color, claim("b").evidence[0].color], [undefined, "pink"], "taking it off one chip leaves the other");
  },
  "put references on one line, and back on their own": async () => {
    await fresh();
    const chip = src => $('.claim[data-cid="a"] .cite[data-src="' + src + '"]');
    eq($$('.claim[data-cid="a"] .cite-line').length, 2, "one line each at first");
    await drag(chip("arXiv:1412.6980"), () => { const r = chip("arXiv:1409.0473").getBoundingClientRect(); return { x: r.right - 4, y: r.top + r.height / 2 }; });
    eq($$('.claim[data-cid="a"] .cite-line').length, 1, "dropped beside the other: one line");
    eq(claim("a").evidence.map(e => [e.src, e.line]), [["arXiv:1409.0473", 0], ["arXiv:1412.6980", 0]], "both on line 0");
    await drag(chip("arXiv:1409.0473"), () => { const r = chip("arXiv:1412.6980").getBoundingClientRect(); return { x: r.left + 4, y: r.bottom + 6 }; });
    eq($$('.claim[data-cid="a"] .cite-line').length, 2, "dropped below the line: a line of its own");
    eq(claim("a").evidence.map(e => e.src), ["arXiv:1412.6980", "arXiv:1409.0473"], "order");
  },
  "undo and redo": async () => {
    await fresh();
    assert($("#undo").disabled, "nothing to undo on a freshly opened map");
    $('.claim[data-cid="b"] .stat').click(); await frames();
    eq(claim("b").status, "shaky", "changed");
    $("#undo").click(); await frames();
    eq(claim("b").status, "backed", "after undo");
    $("#redo").click(); await frames();
    eq(claim("b").status, "shaky", "after redo");
    D.body.dispatchEvent(new W.KeyboardEvent("keydown", { key: "z", metaKey: true, bubbles: true, cancelable: true }));
    await frames();
    eq(claim("b").status, "backed", "⌘Z undoes");
  },
  "export, then import": async () => {
    await fresh();
    $('.claim[data-cid="b"] .stat').click();
    const firstId = ac.mapId, text = ac.exportText(S());
    const exported = JSON.parse(text);
    eq(exported.schemaVersion, SCHEMA_VERSION, "exported version");
    const id = ac.importText(text);
    assert(id && id !== firstId, "imported as a new map");
    eq(ac.local.listMaps().length, 2, "two maps in the browser");
    const strip = m => { const o = JSON.parse(JSON.stringify(m)); delete o.savedAt; return o; };
    eq(strip(S()), strip(exported), "the imported map equals the exported one");
    assert(ac.importText("{not json") === null, "bad JSON is refused");
  },
  "maps persist after a reload": async () => {
    await fresh();
    $('.claim[data-cid="b"] .stat').click();
    await loadApp();
    eq(ac.store.S.title, "Test map", "the same map reopens");
    eq(claim("b").status, "shaky", "with the change");
  },
  "a shared map: others' changes arrive while you type, and a save keeps everyone's": async () => {
    const srv = fakeServer(JSON.stringify(FIXTURE));
    window.__acFakeShared = n => (n === "team" ? srv.backend : null);
    try {
      ac.local.clearAll(); ac.local.setPref("me", { name: "Tess", who: "u-tess" });
      await loadApp("&shared=team");
      eq([S().title, $(".brand .sharedtag")?.textContent], ["Test map", "Shared · saved"], "the shared map opens, and says it is shared");
      const tb = D.getElementById("ct-b");
      tb.focus(); tb.textContent = "Mine B"; tb.dispatchEvent(new W.Event("input", { bubbles: true }));
      srv.push(edit(srv.text, (m, c) => { c("c").status = "backed"; }));
      await tick(30); await frames();
      eq([claim("c").status, claim("b").text], ["backed", "Mine B"], "their change arrives, mine stays");
      eq(D.activeElement && D.activeElement.id, "ct-b", "the cursor stays in my field");
      srv.text = edit(srv.text, (m, c) => { c("b").status = "question"; });   // saved, but not heard here yet
      await tick(2300);
      const saved = JSON.parse(srv.text), sv = id => saved.sections.flatMap(x => x.claims).find(c => c.id === id);
      eq([sv("b").text, sv("b").status, sv("c").status], ["Mine B", "question", "backed"], "my save keeps their changes too");
      await tick(30); await frames();
      eq(claim("b").status, "question", "and brings the one I had not seen");
      eq($(".sharedtag").textContent, "Shared · saved", "saved");
      tb.blur(); ac.undo(); await frames();
      eq([claim("b").text, claim("b").status, claim("c").status], ["Claim B", "question", "backed"], "undo takes back my change only");
      await tick(2300);
      eq(JSON.parse(srv.text).sections[0].claims[1].text, "Claim B", "and the undo is saved");
    } finally { delete window.__acFakeShared; await loadApp(); }
  },
  "resolve and reopen a comment thread; Gaps hides resolved until toggled": async () => {
    await fresh();
    ac.local.setPref("me", { name: "Sam", who: "u-sam" });
    $('.claim[data-cid="a"] .cadd').click();
    const f = D.getElementById("cm-a");
    f.textContent = "Check this"; f.dispatchEvent(new W.Event("input", { bubbles: true }));
    f.blur(); await frames();
    eq(!$('.claim[data-cid="a"] .cresolve').hidden, true, "resolve button shows on non-empty comment");
    $('.claim[data-cid="a"] .cresolve').click(); await frames();
    eq(claim("a").resolved?.who, "u-sam", "resolved metadata recorded");
    eq(validate(S()), [], "map with resolved thread is valid");
    eq(!!$('.claim[data-cid="a"] .comment.resolved'), true, "comment has resolved class");
    eq($('.claim[data-cid="a"] .cthread').hidden, true, "resolved thread is collapsed");
    eq(!!$('.qresolved-toggle'), true, "Gaps shows resolved toggle");
    eq($$('.qitem.resolved').length, 0, "resolved item hidden in Gaps by default");
    $('.qresolved-toggle').click();
    eq($$('.qitem.resolved').length, 1, "toggle reveals resolved item in Gaps");
    $('.claim[data-cid="a"] .cshow').click();
    eq($('.claim[data-cid="a"] .cthread').hidden, false, "Show expands resolved thread");
    $('.claim[data-cid="a"] .creopen').click(); await frames();
    eq(!!claim("a").resolved, false, "Reopen clears resolved");
    eq(!$('.qresolved-toggle'), true, "toggle disappears when none resolved");
    ac.undo(); await frames();
    eq(!!claim("a").resolved, true, "undo restores resolved state");
  },
  "shared map notifications: resolving another user's thread logs a targeted event": async () => {
    const initial = edit(JSON.stringify(FIXTURE), (m, c) => {
      c("a").note = "Please check this";
      c("a").noteBy = { name: "Alex", who: "u-alex", time: "2026-12-01T10:00:00Z" };
    });
    const srv = fakeServer(initial);
    window.__acFakeShared = n => (n === "team" ? srv.backend : null);
    try {
      ac.local.clearAll(); ac.local.setPref("me", { name: "Tess", who: "u-tess" });
      await loadApp("&shared=team");
      $('.claim[data-cid="a"] .cresolve').click(); await frames();
      eq(srv.events.length, 1, "one event logged");
      eq(srv.events[0].type, "resolved", "event type is resolved");
      eq(srv.events[0].threadWhos, ["u-alex"], "targets the thread author, not self");
    } finally { delete window.__acFakeShared; await loadApp(); }
  },
};

// ---------- runner ----------
const out = document.getElementById("results"), summary = document.getElementById("summary");
const reporting = new URLSearchParams(location.search).has("report");
const progress = line => { if (reporting) fetch("/__progress", { method: "POST", body: JSON.stringify({ line }) }).catch(() => {}); };
async function run() {
  let pass = 0, fail = 0;
  // A test that reloads the app and fails leaves no app behind, so later tests reload it first.
  const ensureApp = async () => { if (!ac || !W.__ac) await loadApp(); };
  // ?only=<words>: just the tests whose name holds them.
  const only = new URLSearchParams(location.search).get("only");
  for (const [name, fn] of Object.entries(tests)) {
    if (only && !name.includes(only)) continue;
    const li = document.createElement("li"); li.textContent = name + " …"; out.append(li); progress("start: " + name);
    try { await ensureApp(); await fn(); li.textContent = "✓ " + name; li.className = "pass"; pass++; }
    catch (e) { li.textContent = "✗ " + name + " — " + e.message; li.className = "fail"; fail++; console.error(name, e); }
  }
  try { ac.local.clearAll(); } catch (e) {}
  summary.textContent = `${pass} passed, ${fail} failed`;
  summary.className = fail ? "fail" : "pass";
  document.body.dataset.done = fail ? "fail" : "pass";
  // tools/run_tests.py opens this page with ?report=1 and collects the results here.
  if (reporting)
    fetch("/__results", { method: "POST", body: JSON.stringify({ ok: !fail, summary: summary.textContent, items: [...out.children].map(li => li.textContent) }) }).catch(() => {});
}
run();
