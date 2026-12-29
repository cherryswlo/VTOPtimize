"""A pretend VTOP for testing VTOPtimize's bar without logging in to the real one.

Run from the project folder:   python3 tools/mock-vtop/server.py
Then open                       http://localhost:8765/vtop/content

It serves mock.html at /vtop/content (the address real VTOP uses after login) and the extension's own
.js files from the project folder, so the page runs the same code Chrome would. mock.html builds the
pages from what we saw on live VTOP (see feat.md): side menu, Course Page dropdowns, class table with
View buttons, materials page, timetable. A fake `chrome` object stands in for the extension's storage
and background worker.
"""

import http.server
import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.dirname(os.path.abspath(__file__))
PORT = 8765


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path in ("/", "/vtop/content"):
            self.send_file(os.path.join(HERE, "mock.html"), "text/html")
        elif path.endswith(".js") and "/" not in path.strip("/"):
            self.send_file(os.path.join(ROOT, path.strip("/")), "text/javascript")
        else:
            self.send_error(404)

    def send_file(self, file, kind):
        with open(file, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    print(f"Pretend VTOP at http://localhost:{PORT}/vtop/content")
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
