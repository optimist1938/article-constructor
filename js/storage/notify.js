// Opt-in Gmail notification preferences and high-signal event logging for shared maps.
// Only fires for: (1) new comments/replies on threads you're in or sections you created, and (2) thread resolutions.
// Events are debounced per thread so typing never spams; the Google Apps Script digest sender batches and deduplicates them.

import { uid, thread } from "../state/model.js";
import { getPref, setPref } from "./local.js";
import { me } from "./me.js";
import { sharedActive, sharedMapName, putNotifySub, putNotifyEvent } from "./shared.js";

const DEFAULT_PREFS = { email: "", cadence: "daily", onThread: true, onSection: true, googleUid: "" };

export function notifyPrefs() {
  return { ...DEFAULT_PREFS, ...getPref("notifyPrefs", {}) };
}

export async function saveNotifyPrefs(p) {
  const next = { ...DEFAULT_PREFS, ...p };
  setPref("notifyPrefs", next);
  if (sharedActive()) {
    const m = me();
    await putNotifySub(m.who, {
      who: m.who,
      name: m.name || "",
      email: (next.email || "").trim().toLowerCase(),
      cadence: next.cadence || "daily",
      onThread: !!next.onThread,
      onSection: !!next.onSection,
      googleUid: next.googleUid || "",
      updatedAt: new Date().toISOString(),
    });
  }
  return next;
}

// Collect `who` ids to notify for a thread event, excluding the actor (`me().who`).
export function eventTargets(sec, claim, o, kind) {
  const self = me().who;
  const threadWhos = new Set();
  const sectionWhos = new Set();
  for (const e of thread(o)) if (e.noteBy?.who && e.noteBy.who !== self) threadWhos.add(e.noteBy.who);
  if (claim) for (const a of claim.by || []) if (a.who && a.who !== self) threadWhos.add(a.who);
  if (sec?.by?.who && sec.by.who !== self && !threadWhos.has(sec.by.who)) sectionWhos.add(sec.by.who);
  if (kind === "resolved") return { threadWhos: [...threadWhos], sectionWhos: [...sectionWhos] };
  return { threadWhos: [...threadWhos], sectionWhos: [...sectionWhos] };
}

const pending = new Map();
const DEBOUNCE_MS = 4000;

// Queue a debounced notification event for a comment/reply/resolution on a shared map.
export function recordThreadEvent(sec, claim, o, kind) {
  if (!sharedActive() || !sec || !o) return;
  const { threadWhos, sectionWhos } = eventTargets(sec, claim, o, kind);
  if (!threadWhos.length && !sectionWhos.length) return;
  const key = sec.id + ":" + (claim ? claim.id : "sec") + ":" + kind;
  clearTimeout(pending.get(key));
  const run = () => {
    pending.delete(key);
    if (!sharedActive()) return;
    const m = me();
    const replies = o.replies || [];
    const latest = kind === "reply" && replies.length ? replies[replies.length - 1] : o;
    const preview = (latest.note || "").trim().slice(0, 140);
    const id = uid("ev");
    putNotifyEvent(id, {
      id,
      map: sharedMapName(),
      type: kind, // "comment" | "reply" | "resolved"
      secId: sec.id,
      secTitle: (sec.title || "Untitled").slice(0, 80),
      claimId: claim ? claim.id : "",
      claimText: claim ? (claim.fig ? claim.caption || "Table" : claim.text || "").slice(0, 100) : "",
      byWho: m.who,
      byName: m.name || "Someone",
      preview,
      threadWhos,
      sectionWhos,
      at: new Date().toISOString(),
      sentTo: [],
    });
  };
  if (kind === "resolved") run();
  else pending.set(key, setTimeout(run, DEBOUNCE_MS));
}
