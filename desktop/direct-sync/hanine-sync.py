"""Private Hanine sync transport. Run behind Tailscale Serve; never Funnel."""
import base64
import json
import re
import secrets
import threading
import time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

ORIGIN = 'https://jkh2311.github.io'
PREFIX = '/hanine-sync/v1/'
PORT = 18765
EPOCH = secrets.token_hex(16)
LOCK = threading.Condition()
ROOMS = {}
SLOTS = threading.BoundedSemaphore(32)


class Room:
    def __init__(self):
        self.seq = 0
        self.messages = deque(maxlen=128)
        self.touched = time.monotonic()


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def process_request(self, request, address):
        if not SLOTS.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, address)
        except BaseException:
            SLOTS.release()
            raise

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            SLOTS.release()

    def get_request(self):
        sock, addr = super().get_request()
        sock.settimeout(25)
        return sock, addr


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # Never log channel identifiers or encrypted messages.

    def reply(self, code, data=None):
        body = b'' if data is None else json.dumps(data, separators=(',', ':')).encode()
        self.send_response(code)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Vary', 'Origin')
        if self.headers.get('Origin') == ORIGIN:
            self.send_header('Access-Control-Allow-Origin', ORIGIN)
            self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
            self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.end_headers()
        if body:
            try:
                self.wfile.write(body)
            except OSError:
                pass

    def route(self):
        if self.headers.get('Origin') != ORIGIN:
            self.reply(403)
            return None
        try:
            path = urlsplit(self.path)
            channel = path.path.removeprefix(PREFIX)
            if not path.path.startswith(PREFIX) or not re.fullmatch(r'[0-9a-f]{64}', channel):
                self.reply(404)
                return None
            return channel, parse_qs(path.query, max_num_fields=4)
        except ValueError:
            self.reply(400)
            return None

    def room(self, channel):
        # Called only with LOCK held. Bound memory, never persist messages.
        now = time.monotonic()
        for key in list(ROOMS):
            if now - ROOMS[key].touched > 300:
                del ROOMS[key]
        if channel not in ROOMS:
            if len(ROOMS) >= 32:
                return None
            ROOMS[channel] = Room()
        room = ROOMS[channel]
        room.touched = now
        return room

    def do_OPTIONS(self):
        if self.route():
            self.reply(204)

    def do_GET(self):
        route = self.route()
        if not route:
            return
        channel, query = route
        after = query.get('after', [None])[0]
        epoch = query.get('epoch', [None])[0]
        if after is not None and (not re.fullmatch(r'[0-9]{1,16}', after) or epoch != EPOCH):
            self.reply(409)
            return
        with LOCK:
            room = self.room(channel)
            if room is None:
                result = None
            elif after is None:
                result = {'epoch': EPOCH, 'cursor': room.seq, 'messages': []}
            else:
                cursor = int(after)
                LOCK.wait_for(lambda: room.seq != cursor, timeout=15)
                room.touched = time.monotonic()
                if cursor > room.seq or (room.messages and cursor < room.messages[0][0] - 1):
                    result = False
                else:
                    result = {'epoch': EPOCH, 'cursor': room.seq,
                              'messages': [msg for seq, msg in room.messages if seq > cursor]}
        self.reply(503 if result is None else 409 if result is False else 200,
                   result if isinstance(result, dict) else None)

    def do_POST(self):
        route = self.route()
        if not route:
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 40 <= length <= 16384 or self.headers.get('Transfer-Encoding'):
                raise ValueError()
            body = self.rfile.read(length)
            if len(body) != length or len(base64.b64decode(body, validate=True)) < 29:
                raise ValueError()
            message = body.decode('ascii')
        except (ValueError, OSError):
            self.reply(400)
            return
        with LOCK:
            room = self.room(route[0])
            if room is not None:
                room.seq += 1
                room.messages.append((room.seq, message))
                LOCK.notify_all()
        self.reply(204 if room is not None else 503)


if __name__ == '__main__':
    with Server(('127.0.0.1', PORT), Handler) as server:
        print(f'Hanine sync listening on 127.0.0.1:{PORT}', flush=True)
        print('Keep this window open. Use Tailscale Serve, not Funnel.', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
