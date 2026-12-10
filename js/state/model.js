// Pure helpers over a map object (no DOM, no global state). See schema/map.schema.json for the format.

// "question": an open decision (should we include or do this at all?), not a claim with evidence.
export const STATUS = ["backed", "shaky", "missing", "question"];
export const SNAME = { backed: "Backed", shaky: "Shaky", missing: "Missing", question: "Question" };
export const KINDS = { main: "Main text", appendix: "Appendix", parking: "Parking lot" };
// What the statuses mean depends on the map's mode (the three uses of the app).
export const MODES = {
  plan: "Planning my paper",
  reading: "Reading map",
  review: "Review",
};

export const uid = p => p + Math.random().toString(36).slice(2, 8);
export const secById = (S, id) => S.sections.find(x => x.id === id);
export const allClaims = S => S.sections.flatMap(x => x.claims);
// A comment thread on a claim or a section: the comment itself (the object's own `note`, `noteRefs`, `noteBy`), then
// each of its `replies`, which carry the same three fields. `noteBy` is { name, who, time }: who wrote it.
export const thread = o => o.note ? [o, ...(o.replies || [])] : [];
export const byName = e => e.noteBy ? e.noteBy.name || "Someone" : "";
// Every comment and reply on the map (to find the papers they mention).
export const allNotes = S => [...allClaims(S), ...S.sections].flatMap(x => [x, ...(x.replies || [])]);

export function claimRef(S, id) {
  for (const x of S.sections) {
    const k = x.claims.findIndex(c => c.id === id);
    if (k >= 0) return { sec: x, c: x.claims[k], n: claimNo(x, x.claims[k]) };
  }
  return null;
}

// A subsection (`sub: true`) belongs to the nearest section above it, of the same kind, that is not a subsection.
// One with no such section above it counts as a section.
export function parentOf(S, sec) {
  if (!sec.sub) return null;
  const same = S.sections.filter(x => x.kind === sec.kind);
  for (let i = same.indexOf(sec) - 1; i >= 0; i--) if (!same[i].sub) return same[i];
  return null;
}
export const kidsOf = (S, sec) => S.sections.filter(x => x.sub && parentOf(S, x) === sec);

// A section as a mention names it: "§3 Method" in the main text, "A Proofs" in the appendix.
export const secName = (S, sec) => (sec.kind === "main" ? "§" : "") + labelOf(S, sec) + " " + (sec.title || "Untitled");

// Section label: main text 1, 2, 3…; appendix A, B, C…; parking lot P. Subsections: 3.1, 3.2…; A.1…; P.1…
export function labelOf(S, sec) {
  const p = parentOf(S, sec);
  if (p) return labelOf(S, p) + "." + (kidsOf(S, p).indexOf(sec) + 1);
  if (sec.kind === "parking") return "P";
  const top = S.sections.filter(x => x.kind === sec.kind && !parentOf(S, x));
  const i = top.indexOf(sec);
  return sec.kind === "main" ? String(i + 1) : String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : "");
}

// Subsection blocks: a section shows each of its subsections as a block among its claim cards. A block is stored as
// a claim with `link: <subsection id>` (id "L" + that id) so it can be dragged and joined by arrows like a claim; it
// has no text, status or sources of its own and is not counted. syncLinks keeps the blocks in step with the subsections.
export const own = list => list.filter(c => !c.link && !c.fig);
// Figures: a card with `fig` holds a figure of the paper instead of a claim: "table", "image" (a photo) or "draw"
// (a drawing). It sits among the claim cards, moves and takes arrows like one, but has no status and is not counted.
// Numbered across the whole paper in reading order: tables T1, T2…; photos and drawings together F1, F2…
const figKind = c => c.fig === "table" ? "T" : "F";
export const figNo = (S, c) => allClaims(S).filter(x => x.fig && figKind(x) === figKind(c)).indexOf(c) + 1;
export const figLabel = (S, c) => figKind(c) + figNo(S, c);
export const linkId = sub => "L" + sub.id;
export function syncLinks(S) {
  const gone = new Set();
  for (const sec of S.sections) {
    const kids = kidsOf(S, sec), want = new Map(kids.map(k => [linkId(k), k]));
    sec.claims = sec.claims.filter(c => {
      if (!c.link) return true;
      const k = want.get(c.id);
      if (k && c.link === k.id) return true;
      gone.add(c.id); return false;
    });
    for (const k of kids) if (!sec.claims.some(c => c.id === linkId(k))) {
      const row = sec.claims.length ? Math.max(...sec.claims.map(c => Number.isFinite(c.row) ? c.row : 0)) + 1 : 0;
      sec.claims.push({ id: linkId(k), link: k.id, row, from: [], evidence: [], text: "", note: "" });
    }
    // The blocks stand in subsection order (1.1 above 1.2): they keep the places they hold, handed out by number.
    const slots = sec.claims.map((c, i) => c.link ? i : -1).filter(i => i >= 0);
    const rows = slots.map(i => sec.claims[i].row), byId = new Map(slots.map(i => [sec.claims[i].id, sec.claims[i]]));
    slots.forEach((i, j) => { const b = byId.get(linkId(kids[j])); b.row = rows[j]; sec.claims[i] = b; });
  }
  // A block that moved to another section keeps its id, so arrows to it stay; only arrows to vanished blocks go.
  for (const c of allClaims(S)) gone.delete(c.id);
  if (gone.size) for (const c of allClaims(S)) if (c.from) c.from = c.from.filter(id => !gone.has(id));
}
// A subsection's state in one word, for its block: the weakest status among its claims ("" when it has none).
export function worstStatus(list) {
  const c = counts(list);
  return c.missing ? "missing" : c.shaky ? "shaky" : c.question ? "question" : c.backed ? "backed" : "";
}
// The number a claim card shows: claims are numbered 1, 2, 3… in reading order, subsection blocks are not.
export function claimNo(sec, c) { return own(sec.claims.slice(0, sec.claims.indexOf(c) + 1)).length; }

export function counts(list) {
  const c = { backed: 0, shaky: 0, missing: 0, question: 0 };
  for (const cl of list) if (!cl.link && !cl.fig && c[cl.status] != null) c[cl.status]++;
  return c;
}

// Rows: every claim has an integer `row`; claims sharing a row sit side by side. Order in sec.claims = reading order.
// After this, rows are 0, 1, 2… with no gaps and claims are sorted by row.
export function normalizeRows(sec) {
  sec.claims.forEach((c, i) => {
    if (!Number.isFinite(c.row)) c.row = i;
    c.from = c.from || [];
    c.evidence = c.evidence || [];
  });
  sec.claims.sort((a, b) => a.row - b.row);
  let r = -1, prev = null;
  for (const c of sec.claims) { if (c.row !== prev) { r++; prev = c.row; } c.row = r; }
}

// A deep copy of one evidence item, keeping only the known fields.
export function evCopy(e) {
  const o = { src: e.src, note: e.note || "" };
  if (e.label) o.label = e.label;
  if (e.color) o.color = e.color;
  if (e.line != null) o.line = e.line;
  if (e.idea) o.idea = true;
  if (e.venue) o.venue = e.venue;
  if (e.meta) o.meta = JSON.parse(JSON.stringify(e.meta));
  return o;
}
