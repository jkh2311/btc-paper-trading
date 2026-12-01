"""Keep the private sync listener alive without a console window."""
import importlib.util
import logging
from logging.handlers import RotatingFileHandler
from pathlib import Path
import secrets
import socket
import sys
import time

ROOT = Path(__file__).resolve().parent
log = logging.getLogger('hanine-sync')
log.setLevel(logging.INFO)
handler = RotatingFileHandler(ROOT / 'sync.log', maxBytes=65536, backupCount=1, encoding='utf-8')
handler.setFormatter(logging.Formatter('%(asctime)s %(message)s'))
log.addHandler(handler)
spec = importlib.util.spec_from_file_location('hanine_sync', ROOT / 'hanine-sync.py')
relay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(relay)


class PrivateServer(relay.Server):
    def server_bind(self):
        if sys.platform == 'win32':
            self.allow_reuse_address = False
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def run():
    waiting = False
    while True:
        try:
            with PrivateServer(('127.0.0.1', relay.PORT), relay.Handler) as server:
                with relay.LOCK:
                    relay.ROOMS.clear()
                    relay.EPOCH = secrets.token_hex(16)
                waiting = False
                log.info('Private sync server started on loopback.')
                server.serve_forever()
        except OSError:
            if not waiting:
                log.info('Waiting for loopback port (existing server may be running).')
                waiting = True
        except Exception:
            log.exception('Server stopped; retrying.')
        time.sleep(3)


if __name__ == '__main__':
    run()
