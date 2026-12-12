// Who is writing in this browser: { name, who }, kept as the "me" setting. `who` is a random id, so what you wrote
// stays yours when you change your name, and someone else with the same name is still someone else.
// Comments and replies are signed with it (`noteBy`), and claims list everyone who wrote or edited their text (`by`).

import { uid, allClaims, allNotes } from "../state/model.js";
import { getPref, setPref } from "./local.js";

export function me() {
  let m = getPref("me", null);
  if (!m || !m.who) { m = { name: (m && m.name) || "", who: uid("u") }; setPref("me", m); }
  return m;
}
export const isMe = who => !!who && who === me().who;

// Your new name goes on everything on the map signed with your id, and on what you write from now on.
export function setMyName(S, name) {
  const m = me();
  setPref("me", { ...m, name });
  for (const e of allNotes(S)) if (e.noteBy && e.noteBy.who === m.who) e.noteBy.name = name;
  for (const c of allClaims(S)) {
    for (const a of c.by || []) if (a.who === m.who) a.name = name;
    if (c.resolved && c.resolved.who === m.who) c.resolved.name = name;
  }
  for (const sec of S.sections) {
    if (sec.by && sec.by.who === m.who) sec.by.name = name;
    if (sec.resolved && sec.resolved.who === m.who) sec.resolved.name = name;
  }
}
