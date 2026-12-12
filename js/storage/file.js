// Maps as files: export to .json, import from .json, and the outline as Markdown.

import { KINDS, SNAME, labelOf, figLabel, thread } from "../state/model.js";
import { SCHEMA_VERSION } from "../state/schema.js";
import { richMd, richOf, richPlain } from "../ui/richtext.js";
import { citeWho } from "../refs/parse.js";

// The map as the text of a .json file. `savedAt` records when it was exported. `files` ({ id: data URL }, see
// storage/blobs.js) carries the photos and drawings, so the file is complete on its own.
export function exportText(S, files) {
  const out = { schemaVersion: SCHEMA_VERSION, ...JSON.parse(JSON.stringify(S)), savedAt: new Date().toISOString() };
  if (files && Object.keys(files).length) out.files = files;
  return JSON.stringify(out, null, 2) + "\n";
}

export function fileNameFor(S) {
  const base = String(S.title || "map").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "map";
  return base + ".json";
}

export function download(name, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Ask for a .json file; resolves to its text, or null if nothing was chosen.
export function pickFile() {
  return new Promise(resolve => {
    const inp = Object.assign(document.createElement("input"), { type: "file", accept: ".json,application/json" });
    inp.addEventListener("change", async () => resolve(inp.files[0] ? await inp.files[0].text() : null));
    inp.addEventListener("cancel", () => resolve(null));
    inp.click();
  });
}

// The whole map as a Markdown outline (for pasting into a document or a chat).
export function outlineText(S) {
  // A comment's writer, as " (Sam)"; nothing for a comment written before comments were signed.
  const by = e => e.noteBy ? ` (${e.noteBy.name || "someone"})` : "";
  const out = [`# ${S.title}`, "", `Thesis: ${richMd(richOf(S, "thesisHtml", "thesis"))}`, ""];
  for (const kind of Object.keys(KINDS)) {
    const secs = S.sections.filter(x => x.kind === kind); if (!secs.length) continue;
    out.push(`## ${KINDS[kind]}`, "");
    for (const sec of secs) {
      out.push(`### ${labelOf(S, sec)}. ${sec.title}`);
      if (sec.purpose) out.push(`_Point:_ ${richMd(richOf(sec, "purposeHtml", "purpose"))}`);
      if (sec.doubt) out.push("_Unsure about this section._");
      thread(sec).forEach((e, k) => out.push(`_${k ? "Reply" : "Structure comment"}${by(e)}:_ ${e.note}`));
      if (sec.resolved && (sec.note || "").trim()) out.push(`_Resolved${sec.resolved.name ? " by " + sec.resolved.name : ""}._`);
      for (const c of sec.claims) {
        if (c.link) continue;   // a subsection block: the subsection follows as its own heading
        if (c.fig === "table") {   // a table, as a Markdown table
          const cell = x => richPlain(x).replace(/\n/g, " ").replace(/\|/g, "\\|");
          out.push("", `${figLabel(S, c)}.${c.caption ? " " + c.caption : ""}`, "",
            "| " + c.cells[0].map(cell).join(" | ") + " |", "|" + c.cells[0].map(() => " --- |").join(""),
            ...c.cells.slice(1).map(r => "| " + r.map(cell).join(" | ") + " |"), "");
          if (c.view === "chart") out.push(`_Shown as a ${{ line: "line", dot: "dot" }[c.chart] || "bar"} chart._`, "");
          if (c.mark) out.push(`_Status: ${c.mark}._`, "");
          thread(c).forEach((e, k) => out.push(`_${k ? "Reply" : "Comment"}${by(e)}:_ ${e.note}`, ""));
          if (c.resolved && (c.note || "").trim()) out.push(`_Resolved${c.resolved.name ? " by " + c.resolved.name : ""}._`, "");
          continue;
        }
        if (c.fig) {   // a photo or a drawing: its number and caption
          out.push("", `${figLabel(S, c)}. ${c.fig === "draw" ? "Drawing" : "Photo"}${c.caption ? ": " + c.caption : ""}`, "");
          continue;
        }
        out.push(`- [${SNAME[c.status]}] ${richMd(richOf(c, "html", "text"))}${c.where ? ` (${c.where})` : ""}`);
        for (const ev of c.evidence) out.push(`  - ${ev.meta ? `${citeWho(ev.meta)} ${ev.meta.year}, "${ev.meta.title}"${ev.meta.venue ? ", " + ev.meta.venue : ""}, ` : ""}${ev.idea ? "Idea: " : ""}${ev.src}${ev.venue ? " (" + ev.venue + ")" : ""}${ev.note ? " · " + ev.note : ""}`);
        if (c.images?.length) out.push(`  - ${c.images.length === 1 ? "a photo" : c.images.length + " photos"}${c.images.some(p => p.caption) ? ": " + c.images.map(p => p.caption).filter(Boolean).join("; ") : ""}`);
        if (c.by?.length) out.push(`  - by ${c.by.map(a => a.name || "someone").join(", ")}`);
        if (c.fix) out.push(`  - would fix it: ${c.fix}`);
        thread(c).forEach((e, k) => {
          out.push(`  - ${k ? "reply" : "comment"}${by(e)}: ${e.note}`);
          for (const r of e.noteRefs || []) out.push(`    - @${r.at}: ${r.meta ? `"${r.meta.title}", ` : ""}${r.src}`);
        });
        if (c.resolved && (c.note || "").trim()) out.push(`  - resolved${c.resolved.name ? " by " + c.resolved.name : ""}`);
      }
      out.push("");
    }
  }
  return out.join("\n");
}
