#!/usr/bin/env python3
"""Serve Article Constructor from this folder for local use and development.

    python3 tools/serve.py            # http://127.0.0.1:8000
    python3 tools/serve.py 8765       # another port

Like `python3 -m http.server`, but tells the browser not to cache files (so an edited module is
picked up on reload) and accepts many connections at once (the app loads about 20 modules together).
Listens on this computer only (127.0.0.1).
"""
import functools
import http.server
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent


class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class Server(http.server.ThreadingHTTPServer):
    # The page asks for about 20 modules at once; the default listen queue of 5 makes some of them
    # fail to connect (seen on macOS), and the app then does not start.
    request_queue_size = 128


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    handler = functools.partial(NoCache, directory=str(ROOT))
    with Server(("127.0.0.1", port), handler) as httpd:
        print(f"Article Constructor: http://127.0.0.1:{port}/   (tests: /tests/)   Ctrl+C to stop")
        httpd.serve_forever()


if __name__ == "__main__":
    main()
