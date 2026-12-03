#!/usr/bin/env python3
"""Write dist/article-constructor.html: the whole app in one file that opens straight from disk.

    python3 tools/build_single.py

Browsers do not load ES modules from file:// pages, so the normal index.html needs a web server.
This script makes a copy that does not: the CSS is inlined, each module in js/ becomes a data: URL,
an import map ties their names together, and the example map is embedded (read by js/main.js from
<script id="example-map">). The source files are not changed. dist/ is not committed.
"""
import base64
import json
import pathlib
import posixpath
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "dist" / "article-constructor.html"
IMPORT = re.compile(r'''((?:^|[\s;}])(?:import|export)\b[^'"]*?\bfrom\s*|(?:^|[\s;}])import\s*\(?\s*)(["'])(\.{1,2}/[^"']+)\2''', re.M)


def name_of(rel):  # js/state/store.js -> @ac/js/state/store.js
    return "@ac/" + rel


def main():
    modules = sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / "js").rglob("*.js"))
    imports = {}
    for rel in modules:
        src = (ROOT / rel).read_text(encoding="utf-8")

        def swap(m):
            target = posixpath.normpath(posixpath.join(posixpath.dirname(rel), m.group(3)))
            if target not in modules:
                raise SystemExit(f"{rel}: imports {m.group(3)}, which is not a module in js/")
            return m.group(1) + m.group(2) + name_of(target) + m.group(2)

        src = IMPORT.sub(swap, src)
        imports[name_of(rel)] = "data:text/javascript;base64," + base64.b64encode(src.encode("utf-8")).decode("ascii")

    page = (ROOT / "index.html").read_text(encoding="utf-8")
    css = "\n".join((ROOT / "css" / f).read_text(encoding="utf-8") for f in ("base.css", "sketch.css"))
    example = (ROOT / "examples" / "attention-is-all-you-need.json").read_text(encoding="utf-8").replace("</", "<\\/")
    page = re.sub(r'\s*<link rel="stylesheet" href="css/[^"]+">', "", page)
    page = page.replace('<script type="module" src="js/main.js"></script>',
                        f"<style>\n{css}</style>\n"
                        f'<script type="importmap">{json.dumps({"imports": imports})}</script>\n'
                        f'<script id="example-map" type="application/json">{example}</script>\n'
                        f'<script type="module">import "{name_of("js/main.js")}";</script>')
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(page, encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB, {len(modules)} modules)")


if __name__ == "__main__":
    main()
