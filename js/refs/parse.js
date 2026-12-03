// Recognising paper references. No network here.
//
// An evidence item whose `src` is a paper id is shown as a citation chip:
//   "arXiv:1706.03762"   an arXiv paper (new or old style id)
//   "doi:10.1162/…"      anything with a DOI
//   "openalex:W123…"     an OpenAlex work without a DOI
// Any other `src` is a free-text source (a report, a file, a book) and shows as a plain chip.

export const AX_NEW = /\d{4}\.\d{4,5}/.source;
const AX_OLD = /[a-z\-]+(?:\.[A-Z]{2})?\/\d{7}/.source;

// What someone typed or pasted -> a stored source id, or null if it is not a paper link or id.
export function parsePaper(s) {
  s = String(s || "").trim().replace(/[?#].*$/, "");
  let m = s.match(new RegExp(`^(?:https?://)?(?:www\\.|export\\.)?arxiv\\.org/(?:abs|pdf|html)/(${AX_OLD}|${AX_NEW})(?:v\\d+)?(?:\\.pdf)?/?$`, "i"))
    || s.match(new RegExp(`^(?:arxiv:\\s*)?(${AX_NEW})(?:v\\d+)?$`, "i")) || s.match(new RegExp(`^arxiv:\\s*(${AX_OLD})(?:v\\d+)?$`, "i"))
    || s.match(new RegExp(`^(?:https?://(?:dx\\.)?doi\\.org/|doi:\\s*)?10\\.48550/arxiv\\.(${AX_NEW})$`, "i"));
  if (m) return "arXiv:" + m[1];
  m = s.match(/^(?:https?:\/\/openalex\.org\/|openalex:\s*)(W\d+)$/i);
  if (m) return "openalex:" + m[1].toUpperCase();
  m = s.match(/^(?:https?:\/\/\S*?|doi:\s*)?(10\.\d{4,9}\/[^\s?#]+?)(?:\/(?:full|abstract|pdf|epdf))?\/?$/i);
  if (!m) return null;
  const doi = decodeURIComponent(m[1]).replace(/\.pdf$/i, ""), ax = doi.match(new RegExp(`^10\\.48550/arxiv\\.(${AX_NEW})$`, "i"));
  return ax ? "arXiv:" + ax[1] : "doi:" + doi;
}

// A stored source id -> { kind, id, doi, label, url, pdf }, or null for a free-text source.
export function paperRef(src) {
  let m = String(src || "").match(/^arXiv:(.+)$/);
  if (m) return { kind: "arxiv", id: m[1], doi: "10.48550/arXiv." + m[1], label: "arXiv:" + m[1], url: "https://arxiv.org/abs/" + m[1], pdf: "https://arxiv.org/pdf/" + m[1] };
  m = String(src || "").match(/^doi:(10\..+)$/i);
  if (m) return { kind: "doi", id: m[1], doi: m[1], label: "doi:" + m[1], url: "https://doi.org/" + m[1] };
  m = String(src || "").match(/^openalex:(W\d+)$/);
  if (m) return { kind: "oa", id: m[1], label: "OpenAlex " + m[1], url: "https://openalex.org/" + m[1] };
  return null;
}

// "Vaswani et al.", "Kingma & Ba", "Hinton".
export function citeWho(meta) {
  const last = n => String(n).trim().split(/\s+/).pop();
  const a = meta.authors || [];
  return !a.length ? "" : a.length === 1 ? last(a[0]) : a.length === 2 ? `${last(a[0])} & ${last(a[1])}` : `${last(a[0])} et al.`;
}

// Short badge name for a journal or conference.
const VENUES = [[/learning representations/i, "ICLR"], [/international conference on machine learning|^icml/i, "ICML"],
  [/neural information processing|neurips|^nips/i, "NeurIPS"], [/computer vision and pattern recognition|^cvpr/i, "CVPR"],
  [/international conference on computer vision|^iccv/i, "ICCV"], [/european conference on computer vision|^eccv/i, "ECCV"],
  [/pattern analysis and machine intelligence/i, "TPAMI"], [/international journal of computer vision/i, "IJCV"],
  [/journal of machine learning research/i, "JMLR"], [/transactions on machine learning research/i, "TMLR"],
  [/artificial intelligence and statistics/i, "AISTATS"], [/uncertainty in artificial intelligence/i, "UAI"],
  [/aaai/i, "AAAI"], [/joint conference on artificial intelligence/i, "IJCAI"], [/robotics: science and systems/i, "RSS"],
  [/conference on robot learning/i, "CoRL"], [/robotics and automation/i, "ICRA"], [/intelligent robots and systems/i, "IROS"],
  [/association for computational linguistics|^acl$/i, "ACL"], [/empirical methods in natural language/i, "EMNLP"],
  [/3d vision/i, "3DV"], [/winter conference on applications of computer vision/i, "WACV"], [/british machine vision/i, "BMVC"],
  [/^nature communications/i, "Nat. Commun."], [/^nature machine intelligence/i, "Nat. Mach. Intell."], [/^nature$/i, "Nature"], [/^science$/i, "Science"],
  [/physical review letters/i, "PRL"], [/siggraph|transactions on graphics/i, "SIGGRAPH"], [/^neural computation$/i, "Neural Comput."]];
export function venueShort(v) {
  if (!v) return "";
  for (const [re, s] of VENUES) if (re.test(v)) return s;
  return v.length <= 14 ? v : v.split(/\s+/).filter(w => /^[A-Z]/.test(w)).map(w => w[0]).join("").slice(0, 8) || v.slice(0, 12) + "…";
}

export const normTitle = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
