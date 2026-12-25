"""Lets recordings in side by side and recognises them one at a time, in the order they came (MOMO-US-410)."""

import contextlib
import threading
import time
from collections import deque
from socketserver import TCPServer

LIMIT_SECONDS = 30
# Each one holds up to 90 seconds of samples, close to 6 MB, while it waits.
ROOM = 32


class Nameless:
    """Goes in front of a server from http.server, which looks up a name for its address when it starts.

    Nothing uses the name, and on a Mac at GitHub the lookup takes 35 seconds."""

    def server_bind(self):
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address


class Dropped(Exception):
    """Why a recording got no text. One word, so nothing of the recording can travel with it."""

    def __init__(self, reason, status=503):
        super().__init__(reason)
        self.reason = reason
        self.status = status


class Turns:
    def __init__(self, limit=LIMIT_SECONDS, room=ROOM, report=lambda reason: None):
        self.limit = limit
        self.report = report
        self.room = threading.BoundedSemaphore(room)
        self.changed = threading.Condition()
        self.line = deque()
        # How long the latest ones waited, for whoever measures it. In memory only: numbers, no names and no text.
        self.waits = deque(maxlen=200)

    @contextlib.contextmanager
    def admit(self):
        if not self.room.acquire(blocking=False):
            self.report("busy")
            raise Dropped("busy")
        try:
            yield
        finally:
            self.room.release()

    def run(self, work, arrived, gone):
        """Runs work(check) when it is this caller's turn. The limit covers waiting and recognising together, and work
        calls check() as it goes, so that nothing is finished for someone who no longer waits for it."""
        mine = object()
        started = None
        reason = "done"

        def check():
            if gone():
                raise Dropped("gone", None)
            if time.monotonic() - arrived >= self.limit:
                raise Dropped("late", 504)

        try:
            with self.changed:
                self.line.append(mine)
                while self.line[0] is not mine:
                    check()
                    # Nobody tells us when a caller hangs up, so look again now and then.
                    self.changed.wait(0.1)
            check()
            started = time.monotonic()
            text = work(check)
            check()
            return text
        except Dropped as dropped:
            reason = dropped.reason
            raise
        except Exception:
            reason = "failed"
            # Without the cause: a library may put the text into its message.
            raise Dropped(reason) from None
        finally:
            ended = time.monotonic()
            with self.changed:
                self.line.remove(mine)
                self.changed.notify_all()
                self.waits.append({
                    "waitedMs": round(((started or ended) - arrived) * 1000),
                    "recognisedMs": None if started is None else round((ended - started) * 1000),
                    "result": reason,
                })
            if reason not in ("done", "gone"):
                self.report(reason)

    def recent(self):
        with self.changed:
            return list(self.waits)
