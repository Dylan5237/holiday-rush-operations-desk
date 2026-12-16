"""Serve the contest UI beside a same-origin API on a local development port."""

import argparse
import json
import re
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from rush.api import PREFIX, csv_api
from scripts.local_bridge import PATH as REHEARSAL_PATH, local_bridge


ROOT = Path(__file__).resolve().parent
API_PATH = re.compile(re.escape(PREFIX) + r"(?:/[a-zA-Z0-9-]+)+")


def handler_for(api, upstream, rehearsal=None):
    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=ROOT / "web", **kwargs)

        def end_headers(self):
            self.send_header("X-Robots-Tag", "noindex, nofollow")
            self.send_header("X-Content-Type-Options", "nosniff")
            path = getattr(self, "path", "").partition("?")[0]
            if (upstream and path == PREFIX + "/health" and self.server.server_address[0] == "127.0.0.1"
                    and self.headers.get("Host") in {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}):
                gateway = urlsplit(upstream)
                port = f":{gateway.port}" if gateway.port else ""
                self.send_header("X-HR-Local-Gateway", f"{gateway.scheme}://{gateway.hostname}{port}")
            self.send_header("Referrer-Policy", "no-referrer")
            if path == "/" or path.endswith((".html", ".js", ".css")):
                self.send_header("Cache-Control", "no-cache")
            if rehearsal:
                self.send_header("Content-Security-Policy", "frame-ancestors 'none'; form-action 'self'; base-uri 'self'")
            super().end_headers()

        def do_GET(self):
            selected = urlsplit(self.path)
            if selected.path == REHEARSAL_PATH:
                return self.send_json(200, json.dumps({"enabled": rehearsal is not None}).encode())
            if selected.path == "/partner" or selected.path.startswith("/partner/"):
                self.send_response(302)
                self.send_header("Location", "/")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            if not selected.path.startswith(PREFIX + "/"):
                return super().do_GET()
            if not API_PATH.fullmatch(selected.path):
                return self.send_error(404)
            if api is not None:
                status, payload = api.response(selected.path, selected.query)
                return self.send_json(status, json.dumps(payload).encode())
            request = Request(upstream + self.path, headers={"Accept": "application/json"})
            try:
                with urlopen(request, timeout=30) as response:
                    self.send_json(response.status, response.read())
            except HTTPError as error:
                if "application/json" in error.headers.get("Content-Type", ""):
                    return self.send_json(error.code, error.read())
                self.send_json(502, b'{"error":{"code":"SCO_GATEWAY_ERROR","message":"SCO did not return JSON"}}')
            except (OSError, URLError):
                self.send_json(502, b'{"error":{"code":"SCO_UNAVAILABLE","message":"SCO could not be reached"}}')

        def do_POST(self):
            selected = urlsplit(self.path)
            local = selected.path == REHEARSAL_PATH
            if local:
                host = f"127.0.0.1:{self.server.server_port}"
                if (not rehearsal or self.path != REHEARSAL_PATH or self.client_address[0] != "127.0.0.1"
                        or self.headers.get("Host") != host or self.headers.get("Origin") != "http://" + host
                        or self.headers.get("X-HR-Rehearsal") != "local"
                        or self.headers.get_content_type() != "application/json"):
                    return self.send_json(403, b'{"error":{"code":"REHEARSAL_DISABLED","message":"Local operator required"}}')
            elif not API_PATH.fullmatch(selected.path):
                return self.send_error(404)
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                length = 0
            if length < 0 or length > 20_000:
                return self.send_json(413, b'{"error":{"code":"BODY_TOO_LARGE","message":"Request body is too large"}}')
            raw = self.rfile.read(length) if length else b""
            if local:
                status, payload = rehearsal(raw)
                return self.send_json(status, json.dumps(payload).encode())
            if api is not None:
                status, payload = api.response_post(selected.path, raw, self.client_address[0])
                return self.send_json(status, json.dumps(payload).encode())
            request = Request(
                upstream + self.path, data=raw, method="POST",
                headers={"Accept": "application/json", "Content-Type": "application/json"},
            )
            try:
                with urlopen(request, timeout=60) as response:
                    self.send_json(response.status, response.read())
            except HTTPError as error:
                if "application/json" in error.headers.get("Content-Type", ""):
                    return self.send_json(error.code, error.read())
                self.send_json(502, b'{"error":{"code":"SCO_GATEWAY_ERROR","message":"SCO did not return JSON"}}')
            except (OSError, URLError):
                self.send_json(502, b'{"error":{"code":"SCO_UNAVAILABLE","message":"SCO could not be reached"}}')

        def send_json(self, status, raw):
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

    return Handler


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dataset", type=Path, help="offline development with the pinned official CSVs")
    mode.add_argument("--sco-url", help="loopback SCO gateway URL, such as http://127.0.0.1:58173")
    parser.add_argument("--port", default=58174, type=int)
    parser.add_argument("--bind", default="127.0.0.1", help="Bind address; use 0.0.0.0 for a public candidate preview")
    parser.add_argument("--weather-state", default=ROOT / ".local/weather.sqlite3", type=Path)
    parser.add_argument("--rehearsal-project", help="Enable local-only handovers on an isolated hr06... instance")
    args = parser.parse_args()
    if args.bind not in {"127.0.0.1", "0.0.0.0"}:
        parser.error("--bind must be 127.0.0.1 or 0.0.0.0")
    if args.sco_url:
        gateway = urlsplit(args.sco_url)
        if (gateway.scheme not in {"http", "https"} or gateway.hostname not in {"localhost", "127.0.0.1"}
                or gateway.username or gateway.password or gateway.path not in {"", "/"} or gateway.query or gateway.fragment):
            parser.error("The SCO gateway must be a loopback HTTP origin without credentials")
    local_api = csv_api(args.dataset, args.weather_state) if args.dataset else None
    upstream = args.sco_url.rstrip("/") if args.sco_url else None
    bridge = local_bridge(args.rehearsal_project, upstream, args.bind) if args.rehearsal_project else None
    with ThreadingHTTPServer((args.bind, args.port), handler_for(local_api, upstream, bridge)) as server:
        print(f"Holiday Rush at http://{args.bind}:{args.port}", flush=True)
        server.serve_forever()
