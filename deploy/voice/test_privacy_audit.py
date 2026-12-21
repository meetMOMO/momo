from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import struct
import subprocess
import sys
import time
import unittest

import privacy_audit as audit

HERE = Path(__file__).resolve().parent


class ScannerTests(unittest.TestCase):
    def test_profile_denies_everything_but_loopback_and_the_private_directory(self):
        text = audit.profile("/tmp/private")
        lines = text.splitlines()
        self.assertIn("(deny network*)", lines)
        self.assertIn("(deny file-write*)", lines)
        self.assertNotIn("(allow network*", text)
        # Later rules win, so the denials must precede the narrow allowances.
        self.assertLess(lines.index("(deny file-write*)"), next(i for i, x in enumerate(lines) if "allow file-write*" in x))
        self.assertTrue(all("localhost" in x for x in lines if x.startswith("(allow network")))

    def test_canary_needles_cover_the_plain_utf16_and_json_forms(self):
        text, needles = audit.canary("abc123z")
        self.assertIn(text.encode(), needles)
        self.assertEqual(audit.count_hits(b"nothing here", needles), 0)
        self.assertEqual(audit.count_hits(("log " + text).encode(), needles), 2)
        self.assertEqual(audit.count_hits(json.dumps(text).encode(), needles), 2)
        self.assertEqual(audit.count_hits(b"abc123z", needles), 1)
        self.assertEqual(audit.count_hits("abc123z".encode("utf-16-le"), needles), 1)

    def test_capture_finds_a_canary_split_across_chunks_exactly_once(self):
        _, needles = audit.canary("split42z")
        text = ("log " + audit.canary("split42z")[0]).encode()
        for cut in range(1, len(text)):
            with self.subTest(cut=cut):
                window = audit.Window(needles)
                # The plain text matches two needles (token and sentence), as in the whole-buffer count.
                self.assertEqual(window.feed(text[:cut]) + window.feed(text[cut:]), audit.count_hits(text, needles))
        window = audit.Window(needles)
        self.assertEqual(sum(window.feed(bytes([b])) for b in text * 2), 2 * audit.count_hits(text, needles))
        self.assertEqual(audit.Window(needles).feed(b"nothing"), 0)

    def test_capture_counts_hits_per_phase_over_a_real_pipe(self):
        _, needles = audit.canary("pipe42z")
        capture = audit.Capture(needles)
        reader, writer = os.pipe()
        with os.fdopen(reader, "rb") as stream:
            capture.attach(stream)
            with os.fdopen(writer, "wb", buffering=0) as sink:
                sink.write(b"x" * 4090 + b"pipe4")
                time.sleep(0.2)
                sink.write(b"2z tail")
            # Join the pump before the reader closes, or it may read from a closed file.
            capture.done()
        self.assertEqual(capture.hits, 1)

    def test_scan_tree_counts_new_audio_and_canary_only(self):
        _, needles = audit.canary("tok42z")
        with TemporaryDirectory() as root:
            base = Path(root)
            old = base / "old.wav"
            old.write_bytes(b"RIFF")
            os.utime(old, (1, 1))
            (base / "a.txt").write_bytes(b"log tok42z line")
            (base / "noext").write_bytes(b"RIFF" + struct.pack("<I", 4))
            (base / "clip.mp3").write_bytes(b"\0")
            (base / "plain.txt").write_bytes(b"hello")
            (base / "node_modules").mkdir()
            (base / "node_modules" / "x.wav").write_bytes(b"RIFF")
            since = time.time() - 60
            birth = getattr(old.stat(), "st_birthtime", 0)
            counts = audit.scan_tree(root, since, needles)
            # The backdated file is skipped only when its creation time is old too.
            expected = 4 + (birth >= since)
            self.assertEqual(counts, {"files": expected, "audio": 2 + (birth >= since), "canary": 1, "unreadable": 0})
            self.assertEqual(audit.scan_tree(root, 0, needles, everything=True)["files"], 5)

    def test_lsof_and_denial_parsing(self):
        output = "\n".join([
            "p1", "f4", "aur", "tIPv4", "n127.0.0.1:4879", "f5", "au", "tIPv4", "n127.0.0.1:4879->127.0.0.1:5000",
            "f6", "aw", "tREG", "n/private/tmp/x/out.wav", "f7", "au", "tCHR", "n/dev/null",
            "f8", "ar", "tREG", "n/Users/x/model.safetensors", "f9", "au", "tREG", "n/dev/tty",
        ])
        sockets, writes = audit.parse_lsof(output)
        self.assertEqual(sockets, {"127.0.0.1:4879", "127.0.0.1:4879->127.0.0.1:5000"})
        self.assertEqual(writes, {"/private/tmp/x/out.wav"})
        self.assertEqual(audit.endpoint_hosts("127.0.0.1:4879->[::1]:5000"), ["127.0.0.1", "[::1]"])
        self.assertEqual(audit.endpoint_hosts("*:4879"), ["*"])
        lines = [
            "kernel: (Sandbox) Sandbox: Python(7) deny(1) network-outbound remote:*:9",
            "kernel: (Sandbox) 3 duplicate reports for Sandbox: Python(7) deny(1) network-outbound remote:*:9",
            "kernel: (Sandbox) Sandbox: Python(7) deny(1) network-outbound /private/var/run/mDNSResponder",
            "kernel: (Sandbox) Sandbox: Python(7) deny(1) file-write-data /x/C/org/com.apple.metal/1/f.list",
            "log: args: 'eventMessage CONTAINS \"(7) deny\"'",
        ]
        self.assertEqual(audit.parse_denials(lines), {
            "network-outbound": 4, "network-outbound.resolver": 1, "file-write-data.metal-cache": 1,
        })

    def test_verdict_flags_leaks(self):
        item = {
            "name": "x", "output": {"canary": 0, "serveBytes": 0}, "tmp": {"canary": 0, "audio": 0, "files": 0},
            "connections": {"samples": 5, "sockets": 1, "nonLoopback": 0, "wildcardBind": 0, "writeOpenAudio": 0},
            "processLog": {"hits_canary": 0}, "denials": {"network-outbound.resolver": 1},
        }
        report = {"sandbox": False, "instances": [item], "systemLog": {"hits_canary": 0, "hits_control": 1},
                  "fileScan": {"repo": {"canary": 0}}}
        self.assertTrue(audit.verdict(report)["pass"])
        for mutate in (
            lambda: item["output"].update(serveBytes=1),
            lambda: item["tmp"].update(audio=1),
            lambda: item["connections"].update(nonLoopback=1),
            lambda: item["connections"].update(samples=0),
            lambda: item["connections"].update(sockets=0),
            lambda: item.pop("connections"),
            lambda: item["denials"].update({"network-outbound": 1}),
            lambda: item["denials"].update({"file-write-data": 1}),
            lambda: report["systemLog"].update(hits_canary=1),
            lambda: report["systemLog"].update(hits_control=0),
            lambda: report["fileScan"]["repo"].update(canary=1),
        ):
            with self.subTest(mutate):
                before = {k: (v.copy() if isinstance(v, dict) else v) for k, v in item.items()}
                saved = (dict(report["systemLog"]), dict(report["fileScan"]["repo"]))
                mutate()
                self.assertFalse(audit.verdict(report)["pass"])
                item.clear()
                item.update(before)
                report["systemLog"].update(saved[0])
                report["fileScan"]["repo"].update(saved[1])


class StubTests(unittest.TestCase):
    def test_failing_model_leaves_no_output_files_or_canary(self):
        # Real Handler and main() with a model that raises with the reply text in the error.
        text, needles = audit.canary("stubtoken1z")
        port = audit.free_port()
        result, tmp = audit.run_instance(
            "stub", [sys.executable, "-B", str(HERE / "privacy_audit.py"), "stub-server", "--port", str(port)],
            port, False, needles, text, audit.stub_drive, ready_timeout=30,
        )
        subprocess.run(["rm", "-rf", tmp, tmp + ".sb"], check=False)
        self.assertEqual(result["requests"]["stub"], {
            "ok": 1, "failBeforeAudio": 1, "failMidStream": 1, "cancelled": 1, "noStore": 4,
        })
        self.assertEqual(result["requests"]["failures"]["statuses"], {
            "badTone": 400, "extraField": 400, "oversize": 400, "malformedJson": 503,
        })
        self.assertEqual(result["output"]["canary"], 0)
        self.assertEqual(result["output"]["serveBytes"], 0)
        self.assertEqual((result["tmp"]["files"], result["tmp"]["canary"], result["tmp"]["audio"]), (0, 0, 0))
        self.assertEqual(result["connections"]["nonLoopback"], 0)

    @unittest.skipUnless(sys.platform == "darwin" and os.path.exists(audit.SANDBOX), "Requires macOS sandbox-exec")
    def test_sandbox_blocks_outside_writes_and_network_but_not_loopback(self):
        control = audit.sandbox_control(sys.executable, audit.free_port())
        self.assertEqual(control, {
            "outsideWriteBlocked": 1, "outsideNetworkBlocked": 1, "loopbackWorks": 1, "outsideFileExists": 0,
        })


if __name__ == "__main__":
    unittest.main()
