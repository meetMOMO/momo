from http.client import HTTPConnection, IncompleteRead
import json
import threading
import unittest

from score import CONFIGS, TONES, score
from server import Handler, HTTPServer


class ReceiverTests(unittest.TestCase):
    asr = tts = True
    speech = "1.7b"

    def setUp(self):
        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.server.models = self
        thread = threading.Thread(target=lambda: self.server.serve_forever(0.01))
        thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(self.server.shutdown)

    def transcribe(self, pcm):
        self.assertEqual(pcm, bytes(4))
        return "临时草稿"

    def synthesize(self, text, tone):
        self.assertEqual(tone, "gentle")
        yield 24000, bytes(8)
        if text == "interrupt":
            raise RuntimeError()
        yield 24000, bytes(12)

    def post(self, path, body, headers=None):
        connection = HTTPConnection(*self.server.server_address, timeout=3)
        self.addCleanup(connection.close)
        mime = "application/octet-stream" if path == "transcribe" else "application/json"
        connection.request("POST", "/" + path, body, {
            "X-Momo": "local-voice", "Content-Type": mime, **(headers or {})
        })
        response = connection.getresponse()
        self.assertEqual(response.getheader("Cache-Control"), "no-store")
        return response

    def test_asr(self):
        self.assertEqual(self.post("transcribe", bytes(4), {"Origin": "null"}).status, 403)
        self.assertEqual(self.post("transcribe", bytes(5)).status, 400)
        self.assertEqual(json.loads(self.post("transcribe", bytes(4)).read()), {"text": "临时草稿"})

    def test_stream(self):
        def run(**fields):
            body = {"tone": "gentle", "text": "ok", "model": self.speech, **fields}
            return self.post("synthesize", json.dumps(body))

        self.assertEqual(run(model="0.6b").status, 400)
        self.assertEqual(run(history=[]).status, 400)
        self.assertEqual(run(tone="invalid").status, 400)
        audio = run().read()
        self.assertEqual(audio[:4], b"RIFF")
        self.assertEqual(audio[44:], bytes(20))
        with self.assertRaises(IncompleteRead):
            run(text="interrupt").read()


class TrialTests(unittest.TestCase):
    def setUp(self):
        self.samples = [{
            "id": f"{i + 1:02}", "tone": TONES[i // 10], "config": CONFIGS[0],
            "language": ("en", "zh", "mixed")[i % 3], "sentAt": i + 1, "committedAt": i + 5001,
            "displayedAt": i + 5501, "playableAt": i + 8001,
        } for i in range(30)]
        self.batch = dict(batch="synthetic", build="x", chat="x", device="x", coldStartMs=1,
                          peakMiB=1, interruptions=0, config=CONFIGS[0], samples=self.samples)
        self.votes = [dict(batch="synthetic", reviewer=r, votes={row["id"]: True for row in self.samples})
                      for r in ("A", "B")]

    def test_joint_votes(self):
        self.votes[0]["votes"].update({"01": False, "02": False, "03": False})
        self.assertTrue(score(self.batch, *self.votes)["pass"])
        self.votes[1]["votes"]["04"] = False
        self.assertFalse(score(self.batch, *self.votes)["pass"])

    def test_latency(self):
        for row in self.samples[:2]:
            row["playableAt"] += 1
        self.assertFalse(score(self.batch, *self.votes)["pass"])
        self.samples[1]["playableAt"] = self.samples[1]["displayedAt"]
        with self.assertRaises(ValueError):
            score(self.batch, *self.votes)

    def test_missing_or_inconsistent(self):
        with self.assertRaises(ValueError):
            score(self.batch, self.votes[0], self.votes[0])
        self.samples[0]["config"] = CONFIGS[1]
        with self.assertRaises(ValueError):
            score(self.batch, *self.votes)
        self.samples.pop(0)
        with self.assertRaises(ValueError):
            score(self.batch, *self.votes)
