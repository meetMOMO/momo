from contextlib import redirect_stderr, redirect_stdout
from http.client import HTTPConnection, IncompleteRead
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch
import json
from importlib.util import find_spec
import struct
import threading
import unittest

from mood import FILES, LONGEST, MODEL, Moods
from score import CONFIGS, TONES, score
from server import Handler, InvalidSpeakerAudio, LocalServer, Models, SPEAKER_MODEL, main, pcm32


class PcmTests(unittest.TestCase):
    @unittest.skipUnless(find_spec("numpy"), "Requires the local voice runtime")
    def test_pcm32(self):
        samples = [-2, -1, -0.5, 0, 2**-31, 0.5, 1, 2]
        self.assertEqual(struct.unpack("<8i", pcm32(samples)), (
            -(2**31), -(2**31), -(2**30), 0, 1, 2**30, 2**31 - 1, 2**31 - 1,
        ))
        self.assertEqual(pcm32([]), b"")
        for invalid in (float("nan"), float("inf"), float("-inf")):
            with self.assertRaises(ValueError):
                pcm32([0, invalid])


class SpeakerTests(unittest.TestCase):
    def test_only_pinned_models_are_loaded(self):
        with TemporaryDirectory() as root:
            directory = Path(root)
            (directory / "speaker").mkdir()
            with self.assertRaisesRegex(ValueError, "Unexpected speaker model"):
                Models(directory, False, None, speaker="other")
            for model, filename in SPEAKER_MODEL.items():
                with self.assertRaises(FileNotFoundError):
                    Models(directory, False, None, speaker=model)
                (directory / "speaker" / filename).write_bytes(b"not the pinned model")
                with self.assertRaisesRegex(ValueError, "checksum mismatch"):
                    Models(directory, False, None, speaker=model)

    def test_speaker_only_shutdown_does_not_import_mlx(self):
        with patch("server.Models") as models, patch("server.LocalServer") as http, \
                patch("sys.argv", ["server.py", "--speaker-model", "campplus", "--port", "0"]), \
                patch.dict("sys.modules", {"mlx": None}), redirect_stdout(StringIO()):
            models.return_value.asr = models.return_value.tts = None
            http.return_value.__enter__.return_value.serve_forever.side_effect = KeyboardInterrupt
            main()
            http.assert_called_once_with(("127.0.0.1", 0), Handler)
            http.return_value.__enter__.return_value.serve_forever.assert_called_once()

    @unittest.skipUnless(find_spec("numpy"), "Requires the optional speaker runtime")
    def test_speaker_input_must_be_valid_speech_pcm(self):
        models = Models(Path(), False, None)
        models.speaker = Mock()
        for pcm in [b"", bytes(3), bytes(32), *[
            struct.pack("<2f", 0.25, invalid) for invalid in [float("nan"), float("inf"), -1.1, 1.1]
        ]]:
            with self.assertRaises(InvalidSpeakerAudio):
                models.speaker_embedding(pcm)
        models.speaker.create_stream.assert_not_called()
        models.speaker.is_ready.return_value = False
        with self.assertRaises(InvalidSpeakerAudio):
            models.speaker_embedding(struct.pack("<f", 0.25))
        models.speaker.compute.assert_not_called()
        models.speaker.is_ready.return_value = True
        models.speaker.compute.return_value = [0.0] * 192
        with self.assertRaisesRegex(ValueError, "Invalid speaker embedding"):
            models.speaker_embedding(struct.pack("<f", 0.25))


class MoodTests(unittest.TestCase):
    def test_only_the_pinned_model_is_loaded(self):
        with TemporaryDirectory() as root:
            with self.assertRaises(FileNotFoundError):
                Moods(Path(root))
            (Path(root) / MODEL).mkdir()
            for name in FILES:
                (Path(root) / MODEL / name).write_bytes(b"not the pinned model")
            with self.assertRaisesRegex(ValueError, "checksum mismatch"):
                Moods(Path(root))

    @unittest.skipUnless(find_spec("numpy"), "Requires the optional mood runtime")
    def test_known_moods_only_and_no_failure_gets_out(self):
        moods = Moods.__new__(Moods)
        moods.model = Mock()
        stream = moods.model.create_stream.return_value
        for heard, expected in [("<|SAD|>", "sad"), ("<|HAPPY|>", "happy"), ("<|EMO_UNKNOWN|>", None), ("", None),
                                ("private text", None)]:
            stream.result.emotion = heard
            self.assertEqual(moods.hear(struct.pack("<f", 0.25)), expected)
        moods.hear(bytes(4 * (LONGEST + 8)))
        rate, samples = stream.accept_waveform.call_args.args
        self.assertEqual((rate, len(samples)), (16_000, LONGEST))
        stream.result.emotion = "<|SAD|>"
        self.assertIsNone(moods.hear(struct.pack("<f", float("nan"))))
        self.assertIsNone(moods.hear(bytes(3)))
        moods.model.decode_stream.side_effect = RuntimeError("private")
        self.assertIsNone(moods.hear(struct.pack("<f", 0.25)))


class ReceiverTests(unittest.TestCase):
    asr = tts = True
    moods = None
    speech = "1.7b"
    speaker_model = None
    speaker = None

    def setUp(self):
        self.voices = []
        self.server = LocalServer(("127.0.0.1", 0), Handler)
        self.server.models = self
        thread = threading.Thread(target=lambda: self.server.serve_forever(0.01))
        thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(self.server.shutdown)

    def transcribe(self, pcm):
        self.assertEqual(pcm, bytes(4))
        return "临时草稿"

    def synthesize(self, text, tone, speaker="Serena"):
        self.assertEqual(tone, "gentle")
        self.voices.append(speaker)
        yield 24000, bytes(8)
        if text == "interrupt":
            raise RuntimeError()
        yield 24000, bytes(12)

    def health(self, headers):
        connection = HTTPConnection(*self.server.server_address, timeout=3)
        self.addCleanup(connection.close)
        connection.request("GET", "/health/ready", headers=headers)
        response = connection.getresponse()
        self.assertEqual(response.getheader("Cache-Control"), "no-store")
        return response

    def test_health_reports_loaded_model_configuration(self):
        headers = {"X-Momo": "local-voice"}
        self.assertEqual(self.health({}).status, 403)
        self.assertEqual(self.health({**headers, "Origin": "null"}).status, 403)
        response = self.health(headers)
        self.assertEqual(response.status, 200)
        self.assertEqual(json.load(response), {
            "service": "momo-local-voice", "input": True, "speech": "1.7b", "speaker": None, "mood": False,
        })
        self.tts = None
        self.assertIsNone(json.load(self.health(headers))["speech"])

    def post(self, path, body, headers=None):
        connection = HTTPConnection(*self.server.server_address, timeout=3)
        self.addCleanup(connection.close)
        mime = "application/octet-stream" if path in ("transcribe", "speaker-embedding") else "application/json"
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

    def test_mood_comes_with_the_text(self):
        self.moods = Mock()
        done = []
        for heard, expected in [("sad", {"text": "临时草稿", "mood": "sad"}), (None, {"text": "临时草稿"})]:
            self.moods.begin.return_value = lambda: done.append(heard) or heard
            self.assertEqual(json.load(self.post("transcribe", bytes(4))), expected)
        self.moods.begin.return_value = lambda: done.append("late") or "sad"
        self.transcribe = lambda pcm: ""
        self.assertEqual(json.load(self.post("transcribe", bytes(4))), {"text": ""})
        # The recording is wiped afterwards, so the other listener is waited for even when recognition fails.
        self.transcribe = Mock(side_effect=RuntimeError("private"))
        self.assertEqual(self.post("transcribe", bytes(4)).status, 503)
        self.assertEqual(done, ["sad", None, "late", "late"])
        self.assertTrue(json.load(self.health({"X-Momo": "local-voice"}))["mood"])

    def test_speaker_embedding_endpoint_uses_loaded_local_model(self):
        audio = struct.pack("<2f", 0.25, -0.5)
        self.assertEqual(self.post("speaker-embedding", audio).status, 404)
        self.speaker_model = "campplus"
        self.speaker = object()
        self.speaker_embedding = Mock(return_value=[0.25] * 192)
        for headers, expected in [({"Origin": "null"}, 403), ({"X-Momo": "wrong"}, 403),
                                  ({"Content-Type": "audio/wav"}, 400),
                                  ({"X-Momo-Speaker-Model": "eres2netv2"}, 409)]:
            self.assertEqual(self.post("speaker-embedding", audio, headers).status, expected)
        self.assertEqual(self.post("speaker-embedding", bytes(5)).status, 400)
        self.speaker_embedding.assert_not_called()
        response = self.post("speaker-embedding", audio, {"X-Momo-Speaker-Model": "campplus"})
        self.assertEqual(response.status, 200)
        self.assertEqual(json.load(response), {"model": "campplus", "embedding": [0.25] * 192})
        # A subsequent request on this single-threaded receiver runs after the handler's cleanup.
        self.assertEqual(json.load(self.health({"X-Momo": "local-voice"}))["speaker"], "campplus")
        self.assertEqual(self.speaker_embedding.call_args.args[0], bytes(len(audio)))
        self.assertEqual(self.speaker_embedding.return_value, [])

    def test_speaker_failures_do_not_return_or_log_private_values(self):
        self.speaker_model = "eres2netv2"
        self.speaker = object()
        audio = struct.pack("<2f", 0.25, -0.5)
        with redirect_stderr(StringIO()) as stderr, redirect_stdout(StringIO()) as stdout:
            for invalid in [[], [1.0], [1.0] * 193, [0.0] * 192, [float("inf")] * 192, [True] * 192,
                            [float("nan")] * 192, ["0.5"] * 192, RuntimeError("private result"), InvalidSpeakerAudio()]:
                self.speaker_embedding = Mock(side_effect=[invalid])
                response = self.post("speaker-embedding", audio)
                self.assertEqual(response.status, 400 if isinstance(invalid, InvalidSpeakerAudio) else 503)
                self.assertEqual(response.read(), b"")
            self.health({"X-Momo": "local-voice"}).read()
        self.assertEqual(stdout.getvalue() + stderr.getvalue(), "")

    def test_stream(self):
        def run(**fields):
            body = {"tone": "gentle", "text": "ok", "model": self.speech, **fields}
            return self.post("synthesize", json.dumps(body))

        self.assertEqual(run(model="0.6b").status, 400)
        self.assertEqual(run(history=[]).status, 400)
        self.assertEqual(run(tone="invalid").status, 400)
        self.assertEqual(run(voice="invalid").status, 400)
        response = run()
        self.assertEqual(response.getheader("Content-Type"), "audio/wav")
        audio = response.read()
        self.assertEqual(struct.unpack("<4sI4s4sIHHIIHH4sI", audio[:44]), (
            b"RIFF", 0xFFFFFFFF, b"WAVE", b"fmt ", 16, 1, 1,
            24_000, 96_000, 4, 32, b"data", 0xFFFFFFFF,
        ))
        self.assertEqual(audio[44:], bytes(20))
        self.assertEqual(run(voice="Vivian").read(), audio)
        self.assertEqual(self.voices, ["Serena", "Vivian"])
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
