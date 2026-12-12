// The map format: a blank map, migration of older maps, and a lenient check used on import.
// The full, strict description is schema/map.schema.json; keep the two in step when the format changes.
//
// Versions
//   0  the claude.ai prototype: no `schemaVersion`, no `mode`; `row` and `from` may be missing.
//   1  adds `schemaVersion`, `mode`, and the optional claim fields `where` and `fix`.

import { STATUS, KINDS, MODES, normalizeRows } from "./model.js";

export const SCHEMA_VERSION = 1;

export function blankMap() {
  return {
    schemaVersion: SCHEMA_VERSION, mode: "plan", title: "Untitled paper", thesis: "",
    sections: [{ id: "s1", kind: "main", title: "Introduction", purpose: "", claims: [] }],
  };
}

// Bring a map of any known version up to SCHEMA_VERSION. Returns a new object; never changes its argument.
export function migrate(input) {
  const S = JSON.parse(JSON.stringify(input));
  const v = Number.isInteger(S.schemaVersion) ? S.schemaVersion : 0;
  if (v > SCHEMA_VERSION) throw new Error(`This map uses format version ${v}; this copy of the app reads up to ${SCHEMA_VERSION}. Update the app.`);
  if (v < 1) {
    S.mode = MODES[S.mode] ? S.mode : "plan";
    S.schemaVersion = 1;
  }
  // Fill the defaults the app relies on (all versions).
  S.title = S.title ?? "";
  S.thesis = S.thesis ?? "";
  S.sections = Array.isArray(S.sections) ? S.sections : [];
  for (const sec of S.sections) {
    sec.title = sec.title ?? "";
    sec.purpose = sec.purpose ?? "";
    sec.claims = Array.isArray(sec.claims) ? sec.claims : [];
    for (const c of sec.claims) { c.text = c.text ?? ""; c.note = c.note ?? ""; }
    normalizeRows(sec);
  }
  if (!S.sections.length) S.sections = blankMap().sections;
  return S;
}

// Check the shape of a map (after migrate). Returns a list of problems in words; empty means fine.
// Lenient on purpose: unknown fields are allowed so newer maps still open.
export function validate(S) {
  const err = [];
  const str = (v, where) => { if (typeof v !== "string") err.push(`${where} should be text`); };
  if (!S || typeof S !== "object") return ["The file is not a map (expected a JSON object)."];
  if (S.schemaVersion !== SCHEMA_VERSION) err.push(`schemaVersion should be ${SCHEMA_VERSION}`);
  if (!MODES[S.mode]) err.push(`mode should be one of ${Object.keys(MODES).join(", ")}`);
  str(S.title, "title"); str(S.thesis, "thesis");
  if (!Array.isArray(S.sections)) return [...err, "sections should be a list"];
  const ids = new Set(), claimIds = new Set();
  // A comment's mentions and writer, and its replies (each with its own).
  const notes = (o, w) => {
    const sig = (s, field) => {
      if (s != null && !(s && typeof s.who === "string" && s.who && ["name", "time"].every(k => s[k] == null || typeof s[k] === "string")))
        err.push(`${w}: ${field} should be { name, who, time }`);
    };
    if (o.noteRefs != null && !(Array.isArray(o.noteRefs) && o.noteRefs.every(r => r && typeof r.src === "string" && typeof r.at === "string"))) err.push(`${w}: noteRefs should be a list of { src, at }`);
    sig(o.noteBy, "noteBy");
    sig(o.resolved, "resolved");
    if (o.replies == null) return;
    if (!Array.isArray(o.replies)) { err.push(`${w}: replies should be a list`); return; }
    o.replies.forEach((r, k) => {
      if (!r || typeof r.id !== "string" || !r.id || typeof r.note !== "string") { err.push(`${w}, reply ${k + 1}: needs id and note`); return; }
      notes({ noteRefs: r.noteRefs, noteBy: r.noteBy }, `${w}, reply ${k + 1}`);
    });
  };
  S.sections.forEach((sec, i) => {
    const w = `section ${i + 1}`;
    if (typeof sec.id !== "string" || !sec.id) err.push(`${w}: missing id`);
    else if (ids.has(sec.id)) err.push(`${w}: id "${sec.id}" is used twice`); else ids.add(sec.id);
    if (!KINDS[sec.kind]) err.push(`${w}: kind should be one of ${Object.keys(KINDS).join(", ")}`);
    str(sec.title, `${w} title`);
    if (sec.note != null) str(sec.note, `${w} note`);
    if (sec.by != null && !(sec.by && typeof sec.by.who === "string" && sec.by.who && (sec.by.name == null || typeof sec.by.name === "string"))) err.push(`${w}: by should be { name, who }`);
    notes(sec, w);
    if (!Array.isArray(sec.claims)) { err.push(`${w}: claims should be a list`); return; }
    sec.claims.forEach((c, j) => {
      const cw = `${w}, claim ${j + 1}`;
      if (typeof c.id !== "string" || !c.id) err.push(`${cw}: missing id`);
      else if (claimIds.has(c.id)) err.push(`${cw}: id "${c.id}" is used twice`); else claimIds.add(c.id);
      if (c.fig != null) {
        if (!["table", "image", "draw"].includes(c.fig)) err.push(`${cw}: fig should be "table", "image" or "draw"`);
        else if (c.fig === "image" && (typeof c.src !== "string" || !c.src)) err.push(`${cw}: a photo needs src`);
        else if (c.fig === "draw" && [c.src, c.scene].some(x => x != null && typeof x !== "string")) err.push(`${cw}: src and scene should be file ids`);
        else if (c.fig === "table" && (!Array.isArray(c.cells) || !c.cells.length || !c.cells.every(r => Array.isArray(r) && r.length && r.length === c.cells[0].length && r.every(x => typeof x === "string"))))
          err.push(`${cw}: cells should be rows of text, all of the same length`);
        if (c.view != null && c.view !== "chart") err.push(`${cw}: view should be "chart"`);
        if (c.chart != null && !["bar", "line", "dot"].includes(c.chart)) err.push(`${cw}: chart should be "bar", "line" or "dot"`);
        if (c.mark != null && !STATUS.includes(c.mark)) err.push(`${cw}: mark should be one of ${STATUS.join(", ")}`);
        if (c.note != null) str(c.note, `${cw} note`);
        notes(c, cw);
        return;
      }
      if (c.link != null) { if (typeof c.link !== "string" || !S.sections.some(x => x.id === c.link)) err.push(`${cw}: link should name a section`); return; }
      if (!STATUS.includes(c.status)) err.push(`${cw}: status should be one of ${STATUS.join(", ")}`);
      str(c.text, `${cw} text`);
      for (const k of ["where", "fix", "note"]) if (c[k] != null) str(c[k], `${cw} ${k}`);
      if (!Array.isArray(c.evidence)) err.push(`${cw}: evidence should be a list`);
      else c.evidence.forEach((e, k) => { if (!e || typeof e.src !== "string" || !e.src) err.push(`${cw}, source ${k + 1}: missing src`); });
      if (c.from != null && !(Array.isArray(c.from) && c.from.every(x => typeof x === "string"))) err.push(`${cw}: from should be a list of claim ids`);
      notes(c, cw);
      if (c.by != null && !(Array.isArray(c.by) && c.by.every(a => a && typeof a.who === "string" && a.who && (a.name == null || typeof a.name === "string")))) err.push(`${cw}: by should be a list of { name, who }`);
      if (c.images != null && !(Array.isArray(c.images) && c.images.every(p => p && typeof p.src === "string" && p.src))) err.push(`${cw}: images should be a list of { src }`);
      if (c.row != null && !Number.isInteger(c.row)) err.push(`${cw}: row should be a whole number`);
    });
  });
  // Arrows must point at claims that exist.
  for (const sec of S.sections) for (const c of sec.claims || []) for (const f of c.from || [])
    if (!claimIds.has(f)) err.push(`claim "${c.id}" rests on "${f}", which is not on the map`);
  return err;
}

// Parse JSON text into a ready map, or throw an Error whose message can be shown to the reader.
export function parseMap(text) {
  let raw;
  try { raw = JSON.parse(text); } catch (e) { throw new Error("The file is not valid JSON."); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("The file is not a map (expected a JSON object).");
  const S = migrate(raw);
  const err = validate(S);
  if (err.length) throw new Error("This map has problems: " + err.slice(0, 4).join("; ") + (err.length > 4 ? ` (and ${err.length - 4} more)` : ""));
  return S;
}
