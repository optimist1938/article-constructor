#!/usr/bin/env python3
"""Run the browser tests (tests/index.html) in headless Chrome and print the results.

    python3 tools/run_tests.py

Needs Google Chrome or Chromium; set CHROME=/path/to/chrome if it is not found. Nothing to install.
It starts a local server on a free port and opens tests/index.html?report=1 in headless Chrome with a
fresh, temporary profile (your own Chrome profile is not touched). With ?report=1 the test page posts
its progress and results back to this server (POST /__progress, /__results). Exits with status 1 if any test fails.
"""
import functools
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from serve import NoCache, ROOT, Server  # noqa: E402

CANDIDATES = [
    os.environ.get("CHROME", ""),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    shutil.which("google-chrome") or "",
    shutil.which("google-chrome-stable") or "",
    shutil.which("chromium") or "",
    shutil.which("chromium-browser") or "",
]


RESULT = {}
PROGRESS = []  # "start: <test>" lines, printed if the page never finishes
DONE = threading.Event()


class Quiet(NoCache):
    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.path not in ("/__results", "/__progress"):
            self.send_error(404)
            return
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
        self.send_response(204)
        self.end_headers()
        if self.path == "/__progress":
            PROGRESS.append(body.get("line", ""))
        else:
            RESULT.update(body)
            DONE.set()


def main():
    chrome = next((c for c in CANDIDATES if c and os.path.exists(c)), None)
    if not chrome:
        sys.exit("Chrome or Chromium not found; set CHROME=/path/to/chrome")
    server = Server(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_address[1]}/tests/?report=1"
    # Chrome may still be writing to its profile as it exits, so leftovers are not an error.
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
        proc = subprocess.Popen(
            [chrome, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
             f"--user-data-dir={profile}", "--window-size=1800,1200", url],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        finished = DONE.wait(timeout=90)
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
    server.shutdown()
    if not finished:
        print("\n".join(PROGRESS))
        sys.exit("No result: the test page did not finish within 90 seconds (the last test started above is the one that hung).")
    if not RESULT.get("ok"):
        print("Progress log:\n" + "\n".join(PROGRESS) + "\n")
    for line in RESULT.get("items", []):
        print(line)
    print(RESULT.get("summary", ""))
    sys.exit(0 if RESULT.get("ok") else 1)


if __name__ == "__main__":
    main()
