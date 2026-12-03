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

export function claimRef(S, id) {
  for (const x of S.sections) {
    const k = x.claims.findIndex(c => c.id === id);
    if (k >= 0) return { sec: x, c: x.claims[k], n: k + 1 };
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

// Section label: main text 1, 2, 3…; appendix A, B, C…; parking lot P. Subsections: 3.1, 3.2…; A.1…; P.1…
export function labelOf(S, sec) {
  const p = parentOf(S, sec);
  if (p) return labelOf(S, p) + "." + (kidsOf(S, p).indexOf(sec) + 1);
  if (sec.kind === "parking") return "P";
  const top = S.sections.filter(x => x.kind === sec.kind && !parentOf(S, x));
  const i = top.indexOf(sec);
  return sec.kind === "main" ? String(i + 1) : String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : "");
}

export function counts(list) {
  const c = { backed: 0, shaky: 0, missing: 0, question: 0 };
  for (const cl of list) c[cl.status]++;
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
