// Three-way merge of a map, for maps that several people edit at once (see storage/shared.js).
//
// merge(base, mine, theirs): `base` is the copy both sides started from; `mine` and `theirs` are the two edited
// copies. The result keeps the changes of both sides. It works field by field:
//   - each field of the map itself (title, thesis, mode…),
//   - each field of each section (title, point, comment, replies…), the section found by its id,
//   - each field of each claim, table or picture card (text, status, sources, comment, replies…), found by its id,
//     with the section it is in counted as one of its fields (so a card moved by one side and edited by the other
//     ends up moved and edited),
//   - the order of the sections, and the order of the cards in each section.
// A field changed on one side only takes that side's value; a field changed on both sides takes mine (the copy about
// to be saved). Something deleted on one side is deleted, unless the other side changed it: then it stays. A section
// deleted on one side comes back if the other side put a card into it, so no card is lost.
// The three maps are not changed; the result shares no objects with them.

// Equal in content, whatever the order of an object's keys.
const stable = v => Array.isArray(v) ? "[" + v.map(stable).join(",") + "]"
  : v && typeof v === "object" ? "{" + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}"
  : JSON.stringify(v);
export const same = (a, b) => a === b || stable(a) === stable(b);
const copy = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const keysOf = (...os) => [...new Set(os.flatMap(o => (o && typeof o === "object" ? Object.keys(o) : [])))];

// One value: mine if I changed it, else theirs. `undefined` means absent (deleted, or never there).
const pick = (b, m, t) => copy(same(m, b) ? t : m);

// An object (map, section head, card) field by field. Added or deleted as a whole on one side: that side wins,
// except that a deletion loses to a change on the other side.
function pickObj(b, m, t, skip = []) {
  if (m === undefined && t === undefined) return undefined;
  if (b === undefined) return copy(m === undefined ? t : t === undefined ? m : fields(m, m, t));   // added (on both sides: mine first)
  if (m === undefined) return same(t, b) ? undefined : copy(t);   // I deleted it: gone, unless they changed it
  if (t === undefined) return same(m, b) ? undefined : copy(m);   // they deleted it: gone, unless I changed it
  return fields(b, m, t);
  function fields(b, m, t) {
    const out = {};
    for (const k of keysOf(b, m, t)) {
      if (skip.includes(k)) continue;
      const v = k in LISTS ? pickList(b[k], m[k], t[k], LISTS[k]) : pick(b[k], m[k], t[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
}

// Lists that two people may add to at once, merged item by item: an item is found by the field named here (or is
// itself the id, for `from`), and items added on either side are all kept. Replies to a comment, a claim's authors,
// sources, photos, and the claims it rests on.
const LISTS = { replies: "id", by: "who", evidence: "src", images: "src", from: "" };
function pickList(b, m, t, key) {
  const arrays = [b, m, t].filter(Array.isArray);
  const ids = a => (Array.isArray(a) ? a.map(x => (key ? x && x[key] : x)) : []);
  // Not lists of distinct ids (the same paper cited twice, say): the whole list, as for any other field.
  if (arrays.some(a => { const i = ids(a); return i.some(x => typeof x !== "string") || new Set(i).size !== i.length; })) return pick(b, m, t);
  const at = a => new Map((Array.isArray(a) ? a : []).map((x, i) => [ids(a)[i], x]));
  const [bb, mm, tt] = [b, m, t].map(at), out = new Map();
  for (const id of new Set([...bb.keys(), ...mm.keys(), ...tt.keys()])) {
    const v = key ? pickObj(bb.get(id), mm.get(id), tt.get(id))
      : (mm.has(id) && tt.has(id)) || (!bb.has(id) && (mm.has(id) || tt.has(id))) ? id : undefined;
    if (v !== undefined) out.set(id, v);
  }
  // Nothing left: an empty list where mine has one (or theirs is a new one), else no field at all.
  if (!out.size) return Array.isArray(m) || (m === undefined && b === undefined && Array.isArray(t)) ? [] : undefined;
  return pickOrder(ids(b), ids(m), ids(t), new Set(out.keys())).map(id => out.get(id));
}

// An order of ids: mine if I changed it, else theirs; then the ids it lacks that the result keeps, each after the id
// it follows on the side that has it (or, first on that side, before the id after it; at the end if none).
function pickOrder(b, m, t, keep) {
  const order = (same(m, b) ? t : m).filter(id => keep.has(id));
  for (const side of [m, t]) side.forEach((id, i) => {
    if (!keep.has(id) || order.includes(id)) return;
    const prev = side.slice(0, i).reverse().find(x => order.includes(x)), next = side.slice(i + 1).find(x => order.includes(x));
    let at = prev !== undefined ? order.indexOf(prev) + 1 : next !== undefined ? order.indexOf(next) : order.length;
    if (prev !== undefined) while (at < order.length && !side.includes(order[at])) at++;   // after what the other side added there
    order.splice(at, 0, id);
  });
  for (const id of keep) if (!order.includes(id)) order.push(id);
  return order;
}

const sectionsById = S => new Map(S.sections.map(s => [s.id, s]));
// Every card as { ...card, sec: <id of its section> }: the section is one of its fields.
function cardsById(S) {
  const out = new Map();
  for (const s of S.sections) for (const c of s.claims) out.set(c.id, { ...c, ["\u0000sec"]: s.id });
  return out;
}
const SEC = "\u0000sec";

export function merge(B, M, T) {
  const out = pickObj(B, M, T, ["sections"]) || {};
  const [bs, ms, ts] = [B, M, T].map(sectionsById), [bc, mc, tc] = [B, M, T].map(cardsById);

  // Cards first: which survive, and in which section.
  const cards = new Map();
  for (const id of new Set([...bc.keys(), ...mc.keys(), ...tc.keys()])) {
    const c = pickObj(bc.get(id), mc.get(id), tc.get(id));
    if (c) cards.set(id, c);
  }
  // Sections: their own fields (without the cards); one deleted but still holding a card comes back.
  const heads = new Map();
  for (const id of new Set([...bs.keys(), ...ms.keys(), ...ts.keys()])) {
    const [b, m, t] = [bs, ms, ts].map(x => x.get(id)), hd = s => s && { ...s, claims: undefined };
    let s = pickObj(hd(b), hd(m), hd(t), ["claims"]);
    if (!s && [...cards.values()].some(c => c[SEC] === id)) s = copy(hd(m) || hd(t));
    if (s) { delete s.claims; heads.set(id, s); }
  }
  // A card whose section is gone everywhere (cannot happen with the rule above, but never lose one): the first section.
  const first = heads.keys().next().value;
  for (const c of cards.values()) if (!heads.has(c[SEC])) c[SEC] = first;

  const ids = S => S.sections.map(s => s.id);
  const secOrder = pickOrder(ids(B), ids(M), ids(T), new Set(heads.keys()));
  out.sections = secOrder.map(sid => {
    const inSec = S => (S.sections.find(s => s.id === sid)?.claims || []).map(c => c.id);
    const keep = new Set([...cards.values()].filter(c => c[SEC] === sid).map(c => c.id));
    const order = pickOrder(inSec(B), inSec(M), inSec(T), keep);
    return { ...heads.get(sid), claims: order.map(id => { const c = cards.get(id); delete c[SEC]; return c; }) };
  });
  return out;
}
