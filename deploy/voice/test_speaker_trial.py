"""Offline test doubles. The measurements from this file must never be used as trial evidence."""

import io
import json
import math
import struct
import unittest
from importlib.util import find_spec
from unittest.mock import patch

import speaker_trial as trial


def make_vector(weight):
    return [weight, math.sqrt(1.0 - weight * weight)] + [0.0] * (trial.DIM - 2)


def clip(index):
    return struct.pack("<f", index / 1000) + struct.pack("<f", 0.1) * (trial.RATE * 3 - 1)


class FakeReceiver:
    load_ms = 1.0

    def __init__(self, abort_at=None):
        self.abort_at = abort_at
        self.ids = []

    def embed(self, data):
        index = round(struct.unpack_from("<f", data)[0] * 1000)
        self.ids.append(index)
        if index == self.abort_at:
            raise TimeoutError()
        return make_vector(1.0 if index < 9 or 15 <= index < 45 else 0.1)


class SpeakerTrialTests(unittest.TestCase):
    def test_normalization_and_bad_vectors(self):
        vector = make_vector(0.6)
        self.assertAlmostEqual(trial.cosine(vector, trial.normalize([2 * x for x in vector])), 1)
        self.assertAlmostEqual(trial.cosine(trial.centroid([vector] * 3), vector), 1)
        for values in ([], vector[:-1], [0] * trial.DIM, [float("nan")] * trial.DIM):
            with self.assertRaises(ValueError):
                trial.normalize(values)
        with self.assertRaises(ValueError):
            trial.centroid([vector] * 2)

    def test_do_not_tune_on_overlapping_incomplete_or_corrupt_development_samples(self):
        for positives, negatives, agreement in (
            ([0.3] * 6, [0.5] * 6, 0.9), ([0.7] * 6, [0.7] * 6, 0.9),
            ([1.0] * 5, [0.3] * 6, 0.6), ([1.0] * 6, [math.nan] * 6, 0.6),
            ([1.0] * 6, [0.3] * 6, 0),
        ):
            with self.assertRaises(ValueError):
                trial.calibrate(positives, negatives, agreement)

    def test_reject_and_accept_boundaries(self):
        limits = trial.calibrate([0.8] * 6, [0.2] * 6, 0.4)
        self.assertEqual(limits, {"reject": 0.36, "accept": 0.6})
        self.assertEqual(trial.classify(0.36, limits), "other")
        self.assertEqual(trial.classify(0.47, limits), "uncertain")
        self.assertEqual(trial.classify(0.6, limits), "self")

    def test_nearest_rank_and_no_pruning(self):
        self.assertEqual(trial.p95(list(range(1, 61))), 57)
        self.assertIsNone(trial.p95([1.0] * 59 + [None]))
        rows = [{"group": group, "id": key, "ms": 99.0, "decision": "other" if group.startswith("other") else "self"}
                for group, key in trial.layout(False)[15:]]
        self.assertTrue(trial.summarize(rows, trial.GROUPS)["meetsOfflineTargets"])
        rows[-1]["decision"] = "self"
        self.assertFalse(trial.summarize(rows, trial.GROUPS)["meetsOfflineTargets"])
        rows[-1]["decision"] = "other"
        rows[-1]["ms"] = None
        self.assertFalse(trial.summarize(rows, trial.GROUPS)["meetsOfflineTargets"])
        with self.assertRaises(ValueError):
            trial.summarize(rows[1:], trial.GROUPS)

    def test_participant_pipe_refuses_ambiguous_identity_order_and_extra_fields(self):
        for header in ({"id": "enroll-02", "frames": 2}, {"id": "enroll-01", "frames": True},
                       {"id": "enroll-01", "frames": 4, "name": "extra"},
                       {"id": "enroll-01", "frames": trial.RATE * 91}):
            with self.assertRaises(ValueError):
                next(trial.consented_clips(io.BytesIO(json.dumps(header).encode() + b"\n")))
        self.assertEqual(len(trial.layout(True)), 105)
        partial = b'{"id":"enroll-01","frames":2}\n' + b'\x00' * 7
        self.assertEqual(list(trial.consented_clips(io.BytesIO(partial))), [])

    def test_participant_audio_requires_explicit_consent_even_before_model_load(self):
        with patch("sys.argv", ["speaker_trial.py", "--consented-pipe"]), patch("sys.stderr", io.StringIO()):
            with self.assertRaises(SystemExit) as error:
                trial.main()
            self.assertEqual(error.exception.code, 2)


@unittest.skipUnless(find_spec("numpy"), "NumPy is an optional local voice dependency")
class SpeakerBatchTests(unittest.TestCase):
    def test_identical_inputs_and_frozen_calibration_no_biometric_outputs(self):
        receivers = {name: FakeReceiver() for name in trial.SPEAKER_MODEL}
        with patch.object(trial, "calibrate", wraps=trial.calibrate) as fit:
            def clips():
                for i in range(75):
                    if i >= 15:
                        self.assertEqual(fit.call_count, 2)
                    yield clip(i)
            result = trial.compare(clips(), receivers)
        for name, report in result.items():
            self.assertEqual(receivers[name].ids, list(range(75)))
            self.assertEqual(report["selfAccepted"], 30)
            self.assertEqual(report["otherFalseAccepts"], 0)
            self.assertEqual(len(report["rows"]), 60)
            for row in report["rows"]:
                self.assertEqual(set(row), {"id", "group", "decision", "ms"})
                self.assertIsInstance(row["decision"], str)
        encoded = json.dumps(result).lower()
        for field in ('"embedding"', '"score"', '"samples"', '"audio"'):
            self.assertNotIn(field, encoded)

    def test_timeout_undetected_missing_and_late_result_cannot_count_as_a_rejection(self):
        receiver = FakeReceiver(abort_at=45)
        clips = (clip(i) if i != 46 else b"" for i in range(74))
        report = trial.compare(clips, {"campplus": receiver})["campplus"]
        self.assertEqual(report["incomplete"], ["otherNear-01", "otherNear-02", "otherFar-15"])
        self.assertEqual(report["decisions"]["otherNear"], {"other": 13, "timeout": 1, "undetected": 1})
        self.assertIsNone(report["verificationP95Ms"])
        self.assertFalse(report["meetsOfflineTargets"])
        with patch.object(trial.time, "perf_counter", side_effect=[0, trial.TIMEOUT_MS / 1000]):
            self.assertEqual(trial.measure(receiver, clip(0))[0], "timeout")

    def test_reject_reused_clips_invalid_enrollment_and_nonfinite_or_short_audio(self):
        receiver = FakeReceiver()
        for clips in ([clip(i) for i in range(15)] + [clip(0)], [clip(0)[:-4]], [clip(0)] * 3, [b""]):
            with self.assertRaises(ValueError):
                trial.compare(clips, {"campplus": receiver})
        for invalid in (b"\0" * trial.RATE * 4, struct.pack("<f", math.nan) * trial.RATE, clip(2)[:1024]):
            self.assertEqual(trial.measure(receiver, invalid)[0], "invalid")


if __name__ == "__main__":
    unittest.main()
