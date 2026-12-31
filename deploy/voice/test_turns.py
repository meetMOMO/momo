from contextlib import closing
from http.client import HTTPConnection
import json
import struct
import threading
import time
import unittest

from cuda import Server
from server import Handler
from turns import Dropped, Turns

HEADERS = {"X-Momo": "local-voice", "Content-Type": "application/octet-stream"}


class QueueTests(unittest.TestCase):
    """The real receiver and queue, with a stand-in for the model that can be held up."""

    asr = True
    tts = speaker = speech = speaker_model = moods = None

    def start(self, limit=30, room=32):
        self.reports = []
        self.recognised = []
        self.running = self.most = 0
        # Held up in a step that cannot be interrupted, or between two steps.
        self.stuck = False
        self.held = threading.Event()
        self.addCleanup(self.held.set)
        self.server = Server(("127.0.0.1", 0), Handler)
        self.server.models = self
        self.server.turns = Turns(limit, room, self.reports.append)
        thread = threading.Thread(target=lambda: self.server.serve_forever(0.01))
        thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(self.server.shutdown)

    def transcribe(self, pcm, check):
        number = struct.unpack("<f", pcm)[0]
        self.pcm = pcm
        self.running += 1
        self.most = max(self.most, self.running)
        self.recognised.append(number)
        try:
            while not self.held.wait(0.01):
                if not self.stuck:
                    check()
            if number == 13:
                raise RuntimeError("只有我知道的暗号")
            return f"第 {number:.0f} 段"
        finally:
            self.running -= 1

    def open(self, number):
        connection = HTTPConnection(*self.server.server_address, timeout=5)
        self.addCleanup(connection.close)
        connection.request("POST", "/transcribe", struct.pack("<f", number), HEADERS)
        return connection

    def until(self, condition):
        end = time.monotonic() + 5
        while not condition():
            self.assertLess(time.monotonic(), end)
            time.sleep(0.005)

    def waiting(self, count):
        self.until(lambda: len(self.server.turns.line) == count)

    def get(self, path, headers=HEADERS):
        with closing(HTTPConnection(*self.server.server_address, timeout=1)) as connection:
            connection.request("GET", path, headers=headers)
            response = connection.getresponse()
            return response.status, response.read()

    def test_one_at_a_time_in_order_and_everyone_gets_their_own(self):
        self.start()
        connections = []
        for number in range(6):
            connections.append(self.open(number))
            self.waiting(number + 1)
        # The health check does not stand in line.
        begun = time.monotonic()
        self.assertEqual(self.get("/health/ready")[0], 200)
        self.assertLess(time.monotonic() - begun, 0.5)
        self.assertEqual(self.recognised, [0])
        self.held.set()
        for number, connection in enumerate(connections):
            response = connection.getresponse()
            self.assertEqual((response.status, json.load(response)), (200, {"text": f"第 {number} 段"}))
        self.assertEqual((self.recognised, self.most, self.reports), ([0, 1, 2, 3, 4, 5], 1, []))
        self.assertEqual(self.get("/waits", {})[0], 403)
        waits = json.loads(self.get("/waits")[1])
        self.assertEqual([row["result"] for row in waits], ["done"] * 6)
        for row in waits:
            self.assertEqual(set(row), {"waitedMs", "recognisedMs", "result"})
            self.assertGreaterEqual(row["waitedMs"], 0)
        self.until(lambda: not any(self.pcm))

    def test_too_late_is_dropped_and_never_done_afterwards(self):
        self.start(limit=0.4)
        self.stuck = True
        first = self.open(1)
        self.waiting(1)
        response = self.open(2).getresponse()
        self.assertEqual((response.status, response.read()), (504, b""))
        self.held.set()
        # The first one was finished too late for anyone to want it.
        response = first.getresponse()
        self.assertEqual((response.status, response.read()), (504, b""))
        self.assertEqual(json.load(self.open(3).getresponse()), {"text": "第 3 段"})
        self.assertEqual((self.recognised, self.reports), ([1, 3], ["late", "late"]))
        waits = self.server.turns.recent()
        self.assertEqual([row["result"] for row in waits], ["late", "late", "done"])
        self.assertIsNone(waits[0]["recognisedMs"])
        self.assertGreaterEqual(waits[0]["waitedMs"], 400)

    def test_a_result_that_comes_too_late_is_not_handed_out(self):
        turns = Turns(limit=0.05)
        with self.assertRaises(Dropped) as raised:
            turns.run(lambda check: time.sleep(0.1) or "晚了", time.monotonic(), lambda: False)
        self.assertEqual((raised.exception.reason, raised.exception.status), ("late", 504))
        self.assertIsNone(raised.exception.__cause__)

    def test_hanging_up_gives_up_the_place(self):
        self.start()
        first = self.open(1)
        self.waiting(1)
        second = self.open(2)
        self.waiting(2)
        third = self.open(3)
        self.waiting(3)
        second.close()
        self.waiting(2)
        # Also the one being recognised: it stops before the end.
        first.close()
        self.waiting(1)
        self.held.set()
        self.assertEqual(json.load(third.getresponse()), {"text": "第 3 段"})
        self.assertEqual((self.recognised, self.reports), ([1, 3], []))

    def test_only_so_many_at_once(self):
        self.start(room=1)
        first = self.open(1)
        self.waiting(1)
        self.assertEqual(self.open(2).getresponse().status, 503)
        self.assertEqual(self.get("/health/ready")[0], 200)
        self.held.set()
        self.assertEqual(first.getresponse().status, 200)
        self.assertEqual((self.recognised, self.reports), ([1], ["busy"]))

    def test_a_failure_says_nothing_about_the_recording_and_the_next_one_works(self):
        self.start()
        self.held.set()
        response = self.open(13).getresponse()
        self.assertEqual((response.status, response.read()), (503, b""))
        self.assertEqual(json.load(self.open(4).getresponse()), {"text": "第 4 段"})
        self.assertEqual(self.reports, ["failed"])
        self.assertNotIn("暗号", json.dumps(self.server.turns.recent(), ensure_ascii=False))
