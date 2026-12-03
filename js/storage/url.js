// Open a map from a web address: index.html?map=<url of a .json file>.
// GitHub page links ("github.com/<owner>/<repo>/blob/<branch>/<path>") are turned into their raw-file address,
// because only raw files can be fetched from a page. The server must allow cross-site requests (GitHub raw files,
// GitHub Pages and gists do).

export const mapParam = () => new URLSearchParams(location.search).get("map");

export function rawUrl(u) {
  const url = new URL(u, location.href);
  if (!/^https?:$/.test(url.protocol)) throw new Error("Only http and https addresses can be opened.");
  const m = url.hostname === "github.com" && url.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
  if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
  return url.href;
}

export async function fetchMapText(u) {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(rawUrl(u), { signal: ctl.signal });
    if (!r.ok) throw new Error(`The address answered ${r.status}.`);
    return await r.text();
  } catch (e) {
    throw new Error(e.name === "AbortError" ? "The address did not answer." : e instanceof TypeError ? "The address could not be reached, or it does not allow other sites to read it." : e.message);
  } finally { clearTimeout(tm); }
}
