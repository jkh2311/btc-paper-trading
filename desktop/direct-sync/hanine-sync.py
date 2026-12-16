"""Private Hanine sync transport. Run behind Tailscale Serve; never Funnel."""
import base64
import csv
import math
import json
import re
import secrets
import threading
import time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit, urlencode, quote
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

ORIGIN = 'https://jkh2311.github.io'
PREFIX = '/hanine-sync/v1/'
PORT = 18765
EPOCH = secrets.token_hex(16)
LOCK = threading.Condition()
ROOMS = {}
SLOTS = threading.BoundedSemaphore(32)


# Read-only, on-demand US market history. No brokerage access or credentials.
# Use only fixed upstream hosts; never forward a caller-supplied URL.
MARKET_PREFIX = '/hanine-market/v1/'
MARKET_LOCK = threading.Lock()
MARKET_CACHE = {}
MARKET_SLOTS = threading.BoundedSemaphore(2)
MARKET_NEXT = 0
MARKET_BACKOFF = 0
MARKET_INTERVALS = {
    '1m': ('1m', 5), '5m': ('5m', 59), '15m': ('15m', 59),
    '30m': ('30m', 59), '1h': ('60m', 729),
    '1d': ('1d', 36525), '1w': ('1wk', 36525), '1M': ('1mo', 36525),
}
MARKET_SPECIAL = {'^NDX': 'Nasdaq-100 Index', 'NQ=F': 'Nasdaq-100 Futures',
                  '^IXIC': 'Nasdaq Composite Index'}


class MarketError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def market_get(url, max_bytes):
    global MARKET_NEXT, MARKET_BACKOFF
    with MARKET_LOCK:
        now = time.monotonic()
        if now < max(MARKET_NEXT, MARKET_BACKOFF):
            raise MarketError(429, 'Upstream cooldown. Retry later.')
        MARKET_NEXT = now + 1.0
    # An ordinary unauthenticated request; do not rotate identities or retry
    # when Yahoo denies access or rate-limits this PC.
    try:
        request = Request(url, headers={'User-Agent': 'HanineMarket/1.0', 'Accept': '*/*'})
        with urlopen(request, timeout=12) as response:
            raw = response.read(max_bytes + 1)
        if len(raw) > max_bytes:
            raise MarketError(502, 'Upstream response too large.')
        return raw
    except HTTPError as exc:
        if exc.code == 429:
            with MARKET_LOCK:
                MARKET_BACKOFF = time.monotonic() + 120
            raise MarketError(429, 'Data provider rate limit; retry after two minutes.') from exc
        raise MarketError(502, 'Data provider HTTP ' + str(exc.code)) from exc
    except (URLError, TimeoutError, OSError) as exc:
        raise MarketError(502, 'Data provider connection failed.') from exc


def market_cached(key, ttl, loader):
    with MARKET_LOCK:
        item = MARKET_CACHE.get(key)
        if item and time.monotonic() - item[0] < ttl:
            return item[1]
    if not MARKET_SLOTS.acquire(blocking=False):
        raise MarketError(503, 'Another market request is running.')
    try:
        data = loader()
        with MARKET_LOCK:
            if len(MARKET_CACHE) >= 12:
                oldest = min(MARKET_CACHE, key=lambda k: MARKET_CACHE[k][0])
                del MARKET_CACHE[oldest]
            MARKET_CACHE[key] = (time.monotonic(), data)
        return data
    finally:
        MARKET_SLOTS.release()


def market_symbols():
    def load():
        raw = market_get('https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt', 4_000_000)
        rows = list(csv.DictReader(raw.decode('utf-8-sig').splitlines(), delimiter='|'))
        symbols = []
        for row in rows:
            symbol = row.get('Symbol', '')
            if row.get('Test Issue') != 'N' or not re.fullmatch(r'[A-Z0-9.-]{1,12}', symbol):
                continue
            symbols.append({'symbol': symbol, 'name': row.get('Security Name', '')[:240],
                            'etf': row.get('ETF') == 'Y'})
        if not symbols:
            raise MarketError(502, 'Nasdaq directory empty or changed.')
        return {'symbols': symbols, 'source': 'Nasdaq Trader', 'at': int(time.time()*1000)}
    return market_cached(('symbols',), 21600, load)


def market_history(symbol, tf):
    if tf not in MARKET_INTERVALS or not (symbol in MARKET_SPECIAL or re.fullmatch(r'[A-Z0-9.-]{1,12}', symbol)):
        raise MarketError(400, 'Invalid symbol or interval.')
    interval, days = MARKET_INTERVALS[tf]

    def load():
        end = int(time.time())
        query = urlencode({'period1': max(0, end-days*86400), 'period2': end,
                           'interval': interval, 'includePrePost': 'false',
                           'events': 'splits', 'includeAdjustedClose': 'true'})
        url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + quote(symbol, safe='') + '?' + query
        try:
            raw = json.loads(market_get(url, 12_000_000))
            result = raw['chart']['result'][0]
            meta = result['meta']
            exchange = str(meta.get('exchangeName', ''))
            if symbol not in MARKET_SPECIAL and exchange not in ('NMS', 'NGM', 'NCM', 'NAS', 'NASDAQ'):
                raise MarketError(400, 'Yahoo did not identify this as Nasdaq-listed.')
            if meta.get('currency') != 'USD':
                raise MarketError(400, 'Only USD market data is supported.')
            stamps = result['timestamp']
            values = result['indicators']['quote'][0]
            rows = []
            for i, stamp in enumerate(stamps):
                try:
                    o,h,l,c = (float(values[k][i]) for k in ('open','high','low','close'))
                    if not all(math.isfinite(x) and x > 0 for x in (o,h,l,c)) or h < max(o,c) or l > min(o,c):
                        continue
                    v = float((values.get('volume') or [])[i] or 0) if i < len(values.get('volume') or []) else 0
                    if not math.isfinite(v) or v < 0:
                        v = 0
                    rows.append({'t': int(stamp)*1000, 'o': o, 'h': h, 'l': l, 'c': c, 'v': v})
                except (TypeError, ValueError, IndexError, OverflowError):
                    continue
            rows = sorted({b['t']: b for b in rows}.values(), key=lambda b: b['t'])
            # Conservative: discard the latest returned bar even if the
            # exchange has already closed; avoid using a forming stock bar.
            rows = rows[:-1]
            if not rows:
                raise MarketError(404, 'No completed historical candles returned.')
            return {'symbol': symbol, 'tf': tf, 'name': str(meta.get('shortName') or meta.get('longName') or symbol)[:160],
                    'bars': rows, 'source': 'Yahoo Finance', 'at': int(time.time()*1000),
                    'timezone': str(meta.get('exchangeTimezoneName') or ''), 'latestOmitted': True}
        except MarketError:
            raise
        except (ValueError, KeyError, TypeError, IndexError, AttributeError) as exc:
            raise MarketError(502, 'Yahoo history response missing or changed.') from exc
    return market_cached(('history', symbol, tf), 180, load)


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

    def market_route(self):
        if not self.path.startswith(MARKET_PREFIX):
            return False
        if self.headers.get('Origin') != ORIGIN:
            self.reply(403)
            return True
        try:
            path = urlsplit(self.path)
            if path.path not in (MARKET_PREFIX+'symbols', MARKET_PREFIX+'history'):
                self.reply(404)
            elif self.command == 'OPTIONS':
                self.reply(204)
            elif path.path.endswith('/symbols'):
                self.reply(200, market_symbols())
            else:
                args = parse_qs(path.query, max_num_fields=2)
                self.reply(200, market_history(args.get('symbol', [''])[0], args.get('tf', [''])[0]))
        except MarketError as exc:
            self.reply(exc.status, {'error': str(exc)})
        except (ValueError, UnicodeError):
            self.reply(400, {'error': 'Invalid market request.'})
        return True

    def do_OPTIONS(self):
        if self.market_route():
            return
        if self.route():
            self.reply(204)

    def do_GET(self):
        if self.market_route():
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
