"""Private Hanine sync transport. Run behind Tailscale Serve; never Funnel."""
import base64
import json
import math
from datetime import datetime
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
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


# Read-only CMC market data, independent of the sync rooms. API key lives
# beside this script on the user's PC, never in the browser or repository.
CMC_PREFIX = '/hanine-dominance/v1/'
CMC_KEY_FILE = Path(__file__).resolve().with_name('cmc-api-key.txt')
CMC_LOCK = threading.Lock()
CMC_SLOT = threading.BoundedSemaphore(1)
CMC_CACHE = {}
CMC_NEXT = 0
CMC_BACKOFF = 0


class CmcError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def cmc_key():
    try:
        key = CMC_KEY_FILE.read_text(encoding='utf-8-sig').strip()
    except FileNotFoundError:
        return ''
    except OSError:
        raise CmcError(503, 'Cannot read local CMC key file.')
    if not re.fullmatch(r'[A-Za-z0-9_-]{16,128}', key):
        raise CmcError(400, 'Invalid local CMC key file.')
    return key


def cmc_point(row, latest=False):
    try:
        stamp = row['last_updated' if latest else 'timestamp']
        dt = datetime.fromisoformat(stamp.replace('Z', '+00:00'))
        if dt.tzinfo is None:
            return None
        t = int(dt.timestamp()*1000)
        p = float(row['btc_dominance'])
        if not (0 < p <= 100 and math.isfinite(p) and 0 < t <= time.time()*1000+60000):
            return None
        v = row.get('quote', {}).get('USD', {}).get('total_volume_24h')
        v = float(v) if v is not None else None
        if v is not None and (not math.isfinite(v) or v < 0):
            v = None
        return {'t': t, 'p': p, 'v': v}
    except (ValueError, TypeError, KeyError, AttributeError, OverflowError):
        return None


def cmc_request(mode, interval='5m', count=0):
    global CMC_NEXT, CMC_BACKOFF
    key = cmc_key()
    if mode == 'history' and not key:
        raise CmcError(401, 'Save your CMC API key locally as cmc-api-key.txt first.')
    cache_key = (mode, interval, count, key != '')
    ttl = 240 if mode == 'latest' else 21600
    with CMC_LOCK:
        now = time.monotonic()
        cached = CMC_CACHE.get(cache_key)
        if cached and now-cached[0] < ttl:
            return cached[1]
        if now < max(CMC_NEXT, CMC_BACKOFF):
            raise CmcError(429, 'CMC cooldown; retry later.')
    if not CMC_SLOT.acquire(blocking=False):
        raise CmcError(503, 'Another CMC request is running.')
    try:
        with CMC_LOCK:
            CMC_NEXT = time.monotonic() + 1
        # Fixed official endpoint only. No caller URL, no credential in URL.
        base = 'https://pro-api.coinmarketcap.com'
        headers = {'Accept': 'application/json', 'User-Agent': 'HanineDominance/1.0'}
        if key:
            headers['X-CMC_PRO_API_KEY'] = key
        else:
            base += '/public-api'
        params = {'convert': 'USD'}
        if mode == 'history':
            params.update({'interval': interval, 'count': count, 'aux': 'btc_dominance,total_volume_24h'})
        url = base + '/v1/global-metrics/quotes/' + ('historical' if mode == 'history' else 'latest') + '?' + urlencode(params)
        try:
            with urlopen(Request(url, headers=headers), timeout=15) as response:
                raw = response.read(10_000_001)
            if len(raw) > 10_000_000:
                raise CmcError(502, 'CMC response too large.')
            data = json.loads(raw)
        except HTTPError as exc:
            if exc.code == 429:
                with CMC_LOCK:
                    CMC_BACKOFF = time.monotonic()+900
            raise CmcError(exc.code if exc.code in (400,401,403,429) else 502,
                           'CMC HTTP '+str(exc.code)+'; check API key, plan, range or quota.') from None
        except (URLError, OSError, ValueError) as exc:
            raise CmcError(502, 'CMC connection or JSON response failed.') from None
        if data.get('status', {}).get('error_code', 0) != 0:
            raise CmcError(502, 'CMC API returned an error; check account quota and permissions.')
        if mode == 'history':
            raw_rows = data.get('data', {}).get('quotes', [])
        else:
            raw_rows = [data.get('data', {})]
        if not isinstance(raw_rows, list):
            raise CmcError(502, 'CMC response format changed.')
        points = [p for row in raw_rows if (p := cmc_point(row, mode == 'latest')) is not None]
        points = sorted({p['t']:p for p in points}.values(), key=lambda p:p['t'])
        if not points:
            raise CmcError(502, 'CMC returned no valid dominance observations.')
        result = {'source':'CoinMarketCap','interval':interval if mode=='history' else 'latest',
                  'points':points,'at':int(time.time()*1000)}
        with CMC_LOCK:
            if len(CMC_CACHE) >= 8:
                del CMC_CACHE[min(CMC_CACHE, key=lambda k: CMC_CACHE[k][0])]
            CMC_CACHE[cache_key] = (time.monotonic(),result)
        return result
    finally:
        CMC_SLOT.release()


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

    def cmc_route(self):
        if not self.path.startswith(CMC_PREFIX):
            return False
        if self.headers.get('Origin') != ORIGIN:
            self.reply(403)
            return True
        try:
            path = urlsplit(self.path)
            mode = path.path.removeprefix(CMC_PREFIX)
            if mode not in ('latest', 'history'):
                self.reply(404)
            elif self.command == 'OPTIONS':
                self.reply(204)
            elif mode == 'latest':
                self.reply(200, cmc_request(mode))
            else:
                q = parse_qs(path.query, max_num_fields=2)
                interval = q.get('interval', [''])[0]
                count = int(q.get('count', ['0'])[0])
                if (interval, count) not in (('5m',8064),('daily',365),('daily',1095),('daily',5000)):
                    raise CmcError(400, 'Unsupported history range.')
                self.reply(200, cmc_request(mode, interval, count))
        except CmcError as exc:
            self.reply(exc.code, {'error':str(exc)})
        except (ValueError, TypeError, AttributeError):
            self.reply(400, {'error':'Invalid CMC request or response.'})
        return True

    def do_OPTIONS(self):
        if self.cmc_route():
            return
        if self.route():
            self.reply(204)

    def do_GET(self):
        if self.cmc_route():
            return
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
