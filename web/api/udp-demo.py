"""A fixed-size experiment on server loopback. There is no remote target or image input."""
import json
import sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from threading import Lock
from urllib.parse import parse_qs, urlsplit

# stage.mjs packages just the two research modules and the public sample.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from udp_demo import demo
from udp_lab import PROFILES

running = Lock()


# Accept a preset name and run the fixed test on this machine only.
class handler(BaseHTTPRequestHandler):
    def reply(self, status, value):
        body = json.dumps(value, allow_nan=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        params = parse_qs(urlsplit(self.path).query)
        profile = params.get('profile', [''])[0]
        if self.headers.get('X-SeaLink') != 'test' or profile not in PROFILES:
            return self.reply(400, {'error': 'Choose a supported profile.'})
        if not running.acquire(blocking=False):
            return self.reply(409, {'error': 'Another test is running. Retry shortly.'})
        try:
            report = demo(profile)
            self.reply(200, {**report, 'host': 'server'})
        except (OSError, RuntimeError, ValueError, AssertionError):
            self.reply(503, {'error': 'The live experiment is unavailable. Saved measurements are still accessible.'})
        finally:
            running.release()
