"""Serve the app locally with caching turned off, so edits and rebuilt data always show on reload.

    .venv/Scripts/python.exe scripts/serve.py            # http://localhost:8550
    .venv/Scripts/python.exe scripts/serve.py 9000       # another port
"""
import functools
import http.server
import os
import sys

APP = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "app"))


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache, must-revalidate")
        super().end_headers()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8550
    handler = functools.partial(NoCacheHandler, directory=APP)
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as httpd:
        print(f"Serving {APP} at http://localhost:{port}  (Ctrl+C to stop)")
        httpd.serve_forever()


if __name__ == "__main__":
    main()
