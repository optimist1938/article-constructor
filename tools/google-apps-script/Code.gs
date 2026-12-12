/**
 * Article Constructor — Anti-spam Gmail Digest Sender (Google Apps Script)
 *
 * Runs on a time-driven trigger (e.g. every hour) and sends at most ONE short,
 * deduplicated digest email per opted-in subscriber, grouped by section with
 * direct deep links to each updated thread.
 */

const CONFIG = {
  PROJECT_ID: "article-constructor",
  MAP_NAME: "clifford-flow",
  APP_URL: "https://optimist1938.github.io/article-constructor/",
  MAX_THREADS_PER_SECTION: 5,
  CLEANUP_DAYS: 14,
};

function sendDigests() {
  const subs = listDocs(`maps/${CONFIG.MAP_NAME}/notify_subs`);
  const events = listDocs(`maps/${CONFIG.MAP_NAME}/notify_events`);
  if (!subs.length || !events.length) return;

  const props = PropertiesService.getScriptProperties();
  const now = Date.now();

  for (const sub of subs) {
    if (!sub.email || sub.cadence === "off") continue;
    if (sub.cadence === "daily") {
      const last = Number(props.getProperty("lastSent:" + sub.who) || 0);
      if (now - last < 23 * 3600 * 1000) continue;
    }

    const mine = events.filter(ev => {
      if ((ev.sentTo || []).includes(sub.who)) return false;
      const inThread = sub.onThread && (ev.threadWhos || []).includes(sub.who);
      const inSec = sub.onSection && (ev.sectionWhos || []).includes(sub.who);
      return inThread || inSec;
    });
    if (!mine.length) continue;

    // Deduplicate by thread (secId + ":" + claimId) so 10 replies become 1 line.
    const bySec = new Map();
    for (const ev of mine) {
      const sk = ev.secId || "unknown";
      if (!bySec.has(sk)) bySec.set(sk, { secId: sk, secTitle: ev.secTitle || "Untitled", threads: new Map() });
      const sec = bySec.get(sk);
      const tk = ev.claimId || "_sec";
      if (!sec.threads.has(tk)) {
        sec.threads.set(tk, {
          claimId: ev.claimId || "",
          claimText: ev.claimText || "",
          comments: 0,
          replies: 0,
          resolvedBy: null,
          latestBy: ev.byName || "Someone",
          latestPreview: ev.preview || "",
          latestAt: ev.at || "",
        });
      }
      const t = sec.threads.get(tk);
      if (ev.type === "resolved") t.resolvedBy = ev.byName || "Someone";
      else if (ev.type === "reply") t.replies++;
      else t.comments++;
      if ((ev.at || "") >= t.latestAt) {
        t.latestAt = ev.at || "";
        if (ev.byName) t.latestBy = ev.byName;
        if (ev.preview) t.latestPreview = ev.preview;
      }
    }

    const { subject, text, html } = formatDigest(bySec, mine.length);
    GmailApp.sendEmail(sub.email, subject, text, { htmlBody: html });
    props.setProperty("lastSent:" + sub.who, String(now));

    for (const ev of mine) {
      const sentTo = [...new Set([...(ev.sentTo || []), sub.who])];
      patchDoc(ev._path, { sentTo });
    }
  }

  cleanupOldEvents(events, now);
}

function formatDigest(bySec, totalEvents) {
  let threadCount = 0;
  for (const s of bySec.values()) threadCount += s.threads.size;
  const mapUrl = `${CONFIG.APP_URL}?shared=${encodeURIComponent(CONFIG.MAP_NAME)}`;
  const subject = `[Article Constructor] ${threadCount} thread${threadCount === 1 ? "" : "s"} updated in ${CONFIG.MAP_NAME}`;

  const textLines = [`Updates in ${CONFIG.MAP_NAME} (${threadCount} threads from ${totalEvents} events):`, ""];
  const htmlParts = [
    `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:600px;color:#222;line-height:1.45">`,
    `<p style="margin:0 0 12px"><strong>Updates in <a href="${esc(mapUrl)}">${esc(CONFIG.MAP_NAME)}</a></strong> (${threadCount} thread${threadCount === 1 ? "" : "s"})</p>`,
  ];

  for (const sec of bySec.values()) {
    const secUrl = `${mapUrl}#sec=${encodeURIComponent(sec.secId)}`;
    textLines.push(`== ${sec.secTitle} ==`);
    htmlParts.push(`<h3 style="margin:14px 0 6px;font-size:15px"><a href="${esc(secUrl)}" style="color:#111;text-decoration:none">${esc(sec.secTitle)}</a></h3><ul style="margin:0 0 8px;padding-left:18px">`);

    const items = [...sec.threads.values()];
    const shown = items.slice(0, CONFIG.MAX_THREADS_PER_SECTION);
    for (const t of shown) {
      const link = t.claimId ? `${mapUrl}#sec=${encodeURIComponent(sec.secId)}&claim=${encodeURIComponent(t.claimId)}` : secUrl;
      const target = t.claimText ? `"${t.claimText}"` : "Structure comment";
      const parts = [];
      if (t.resolvedBy) parts.push(`✓ Resolved by ${t.resolvedBy}`);
      if (t.comments) parts.push(`${t.comments} new comment${t.comments === 1 ? "" : "s"}`);
      if (t.replies) parts.push(`${t.replies} repl${t.replies === 1 ? "y" : "ies"}`);
      const summary = parts.join(" · ");
      const quote = t.latestPreview ? ` — ${t.latestBy}: "${t.latestPreview}"` : "";
      textLines.push(`  • ${target}: ${summary}${quote}\n    ${link}`);
      htmlParts.push(`<li style="margin:4px 0"><a href="${esc(link)}">${esc(target)}</a>: <strong>${esc(summary)}</strong>${quote ? `<span style="color:#555">${esc(quote)}</span>` : ""}</li>`);
    }
    if (items.length > shown.length) {
      const rest = items.length - shown.length;
      textLines.push(`  • + ${rest} more updated thread${rest === 1 ? "" : "s"}: ${secUrl}`);
      htmlParts.push(`<li style="color:#666">+ ${rest} more updated thread${rest === 1 ? "" : "s"} (<a href="${esc(secUrl)}">open section</a>)</li>`);
    }
    htmlParts.push(`</ul>`);
    textLines.push("");
  }

  htmlParts.push(`<p style="margin-top:16px;font-size:12px;color:#666">To change digest frequency or turn off emails, open Settings in Article Constructor.</p></div>`);
  return { subject, text: textLines.join("\n"), html: htmlParts.join("") };
}

function cleanupOldEvents(events, now) {
  const cutoff = now - CONFIG.CLEANUP_DAYS * 86400 * 1000;
  for (const ev of events) {
    const t = Date.parse(ev.at || "");
    if (!isNaN(t) && t < cutoff) {
      UrlFetchApp.fetch(`https://firestore.googleapis.com/v1/${ev._path}`, { method: "delete", muteHttpExceptions: true });
    }
  }
}

// ---------- Firestore REST helpers ----------
function baseUrl() {
  return `https://firestore.googleapis.com/v1/projects/${CONFIG.PROJECT_ID}/databases/(default)/documents`;
}

function listDocs(colPath) {
  const res = UrlFetchApp.fetch(`${baseUrl()}/${colPath}?pageSize=200`, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return [];
  const data = JSON.parse(res.getContentText());
  return (data.documents || []).map(d => ({ _path: d.name, ...fromFields(d.fields || {}) }));
}

function patchDoc(fullPath, obj) {
  const fields = toFields(obj);
  const mask = Object.keys(obj).map(k => "updateMask.fieldPaths=" + encodeURIComponent(k)).join("&");
  UrlFetchApp.fetch(`https://firestore.googleapis.com/v1/${fullPath}?${mask}`, {
    method: "patch",
    contentType: "application/json",
    payload: JSON.stringify({ fields }),
    muteHttpExceptions: true,
  });
}

function fromFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) out[k] = fromVal(v);
  return out;
}

function fromVal(v) {
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(fromVal);
  if ("mapValue" in v) return fromFields(v.mapValue.fields || {});
  return null;
}

function toFields(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) out[k] = toVal(v);
  return out;
}

function toVal(v) {
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toVal) } };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return { doubleValue: v };
  if (v && typeof v === "object") return { mapValue: { fields: toFields(v) } };
  return { stringValue: String(v ?? "") };
}

function esc(s) {
  return String(s || "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}
