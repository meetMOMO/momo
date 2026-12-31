from contextlib import ExitStack, closing, redirect_stderr
from http.client import HTTPConnection
from io import StringIO
from pathlib import Path
from subprocess import PIPE, Popen, run
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import Mock, patch
import hashlib
import json
import struct
import sys
import unittest

import cuda
from cuda import CardModels, NotStarted, check_card, load, parse_limit, verified, window_attention
from server import listen_address, main
from turns import Dropped

HERE = Path(__file__).parent
SECRET = "只有我知道的暗号"


class OutOfMemoryError(RuntimeError):
    pass


def fake_torch(free=20_000, total=24_000, cards=True):
    torch = SimpleNamespace(OutOfMemoryError=OutOfMemoryError, bfloat16="bfloat16", ones=Mock(), cuda=Mock())
    torch.ones.return_value.sum.return_value.item.return_value = 1
    torch.cuda.is_available.return_value = cards
    torch.cuda.mem_get_info.return_value = (free * 2**20, total * 2**20)
    torch.cuda.memory_reserved.return_value = 6_000 * 2**20
    return torch


class FakeAsr:
    """As much of the official package as we rely on: transcribe calls model.generate and reads its sequences."""

    def __init__(self, tokens=5, error=None):
        self.tokens = tokens
        self.error = error
        self.encoder = SimpleNamespace(layers=[], _prepare_attention_mask=Mock(return_value="mask"))
        self.model = SimpleNamespace(thinker=SimpleNamespace(audio_tower=self.encoder), generate=self.generate)

    def generate(self, input_ids, max_new_tokens, stopping_criteria):
        for _ in range(self.tokens):
            for criterion in stopping_criteria:
                assert criterion(None, None) is False
        if self.error:
            raise self.error
        return SimpleNamespace(sequences=SimpleNamespace(shape=(1, input_ids.shape[1] + self.tokens)))

    def transcribe(self, audio):
        assert audio == ("samples", 16_000)
        self.model.generate(input_ids=SimpleNamespace(shape=(1, 7)), max_new_tokens=2048)
        return [SimpleNamespace(text=" 你好 ")]


class LimitTests(unittest.TestCase):
    def refused(self, says, action, *args):
        with self.assertRaises(NotStarted) as raised:
            action(*args)
        self.assertIn(says, str(raised.exception))

    def test_the_limit_is_required_and_has_to_fit(self):
        for missing in (None, "", "  "):
            self.refused("没有填显存上限 MOMO_ASR_VRAM_MIB", parse_limit, missing)
        for wrong in ("8GB", "-1", "8.5", "八千"):
            self.refused("要填整数", parse_limit, wrong)
        for small in ("0", "4096", "4993"):
            self.refused("太小", parse_limit, small)
        self.assertEqual(parse_limit(" 8192 "), 8192)
        self.refused("比整张显卡还大", check_card, 30_000, 24_000, 24_000)
        # Ollama already has its part. This one does not start, and Ollama loses nothing.
        self.refused("只剩 6000 MiB", check_card, 8192, 6_000, 24_000)
        check_card(8192, 7680, 24_000)

    def test_without_a_limit_nothing_starts(self):
        for limit, says in (([], "没有填显存上限"), (["--vram-mib", ""], "没有填显存上限"), (["--vram-mib", "3000"], "太小")):
            done = run([sys.executable, "-B", str(HERE / "server.py"), "--backend", "cuda", "--input", "--port", "0", *limit],
                       capture_output=True, timeout=30)
            self.assertEqual((done.returncode, done.stderr), (1, b""))
            self.assertIn("语音识别没有启动：", done.stdout.decode())
            self.assertIn(says, done.stdout.decode())


class LoadTests(unittest.TestCase):
    def load(self, torch, asr, limit="8192"):
        package = SimpleNamespace(Qwen3ASRModel=Mock())
        package.Qwen3ASRModel.from_pretrained.side_effect = asr if isinstance(asr, Exception) else lambda *_, **__: asr()
        self.package = package.Qwen3ASRModel.from_pretrained
        with patch.dict("sys.modules", {"torch": torch, "qwen_asr": package}), patch.dict("os.environ"), \
                patch("cuda.verified", return_value=Path("/models/x")), \
                patch("cuda.samples_of", return_value="samples"), patch("cuda.noise", return_value=b""):
            return load(Path("/models"), limit)

    def test_the_limit_holds_before_the_model_is_loaded(self):
        torch = fake_torch()
        limited = torch.cuda.set_per_process_memory_fraction

        class Asr(FakeAsr):
            def __init__(self):
                limited.assert_called_once_with((8192 - 512) / 24_000, 0)
                super().__init__()

        models, summary = self.load(torch, Asr)
        self.assertEqual(self.package.call_args.args, ("/models/x",))
        self.assertEqual(self.package.call_args.kwargs, {
            "dtype": "bfloat16", "device_map": "cuda:0", "max_inference_batch_size": 1, "max_new_tokens": 2048,
        })
        self.assertIn("显存上限 8192 MiB，试识别后占用 6000 MiB", summary)
        self.assertTrue(models.asr)
        self.assertEqual((models.tts, models.speaker, models.speech, models.speaker_model), (None,) * 4)

    def test_refusals_say_why(self):
        for torch, asr, says in [
            (fake_torch(cards=False), FakeAsr, "没有找到能用的 NVIDIA 显卡"),
            (fake_torch(free=5_000), FakeAsr, "只剩 5000 MiB"),
            (fake_torch(), OutOfMemoryError(), "显存上限 8192 MiB 太小"),
            (fake_torch(), lambda: FakeAsr(error=OutOfMemoryError()), "显存上限 8192 MiB 太小"),
            (fake_torch(), lambda: FakeAsr(error=RuntimeError()), "试识别没有成功：识别失败"),
        ]:
            with self.assertRaises(NotStarted) as raised:
                self.load(torch, asr)
            self.assertIn(says, str(raised.exception))
            if "显卡" in says or "只剩" in says:
                self.package.assert_not_called()

    def test_only_the_registered_model(self):
        with TemporaryDirectory() as root:
            path = Path(root) / cuda.MODEL
            path.mkdir()
            with patch.dict(cuda.FILES, {"config.json": hashlib.sha256(b"x").hexdigest()}, clear=True):
                for content, says in ((None, "没有找到模型文件 config.json"), (b"y", "不是同一份")):
                    if content:
                        (path / "config.json").write_bytes(content)
                    with self.assertRaisesRegex(NotStarted, says):
                        verified(Path(root))
                (path / "config.json").write_bytes(b"x")
                self.assertEqual(verified(Path(root)), path)


@patch("cuda.samples_of", return_value="samples")
class ModelTests(unittest.TestCase):
    def reason(self, asr, torch=None, check=lambda: None):
        with self.assertRaises(Dropped) as raised:
            CardModels(asr, torch or fake_torch()).transcribe(b"", check)
        self.assertTrue(raised.exception.__suppress_context__ or raised.exception.__context__ is None)
        return raised.exception.reason

    def test_text_and_failures(self, _):
        self.assertEqual(CardModels(FakeAsr(), fake_torch()).transcribe(b"", lambda: None), "你好")
        self.assertEqual(self.reason(FakeAsr(tokens=2048)), "truncated")
        self.assertEqual(self.reason(FakeAsr(error=OutOfMemoryError(SECRET))), "out_of_memory")
        self.assertEqual(self.reason(FakeAsr(error=RuntimeError(SECRET))), "failed")
        broken = fake_torch()
        broken.ones.side_effect = RuntimeError()
        self.assertEqual(self.reason(FakeAsr(error=RuntimeError(SECRET)), broken), "card_lost")

    def test_it_stops_in_the_middle_when_nobody_waits_any_more(self, _):
        steps = Mock(side_effect=[None, None, Dropped("late", 504)])
        self.assertEqual(self.reason(FakeAsr(tokens=100), check=steps), "late")
        self.assertEqual(steps.call_count, 3)

    def test_the_encoder_listens_in_windows(self, _):
        hooks = []
        layer = SimpleNamespace(register_forward_pre_hook=lambda hook, with_kwargs: hooks.append(hook))
        encoder = SimpleNamespace(layers=[layer, layer], _prepare_attention_mask=Mock(return_value="mask"))
        window_attention(encoder)
        self.assertEqual(len(hooks), 2)
        self.assertEqual(hooks[0](layer, ("states", "windows"), {}), (("states", "windows"), {"attention_mask": "mask"}))
        encoder._prepare_attention_mask.assert_called_once_with("states", "windows")


# Stands in for the card and says everything it hears, the way a careless library would.
CHATTY = f"""
import argparse, os, pathlib, sys
import cuda
from server import Handler

class Chatty:
    asr = True
    tts = speaker = speech = speaker_model = moods = None
    def transcribe(self, pcm, check):
        print({SECRET!r}, pcm)
        print({SECRET!r}, file=sys.stderr)
        os.write(1, {SECRET!r}.encode())
        os.write(2, {SECRET!r}.encode())
        if pcm[0] == 1: raise RuntimeError({SECRET!r})
        if pcm[0] == 2: raise cuda.Dropped("card_lost")
        return {SECRET!r}

options = argparse.Namespace(host=sys.argv[1], port=0, models=None, vram_mib="")
sys.exit(cuda.run(options, Handler, lambda *_: (Chatty(), "替身。")))
"""


class LogTests(unittest.TestCase):
    def test_only_the_start_and_kinds_of_errors_are_logged_and_nothing_is_written(self):
        with TemporaryDirectory() as folder:
            # Leaving `Popen` waits for the program to end, so it is killed first when something here goes wrong.
            with Popen([sys.executable, "-B", "-c", CHATTY, "0.0.0.0"], cwd=folder, stdout=PIPE, stderr=PIPE,
                       env={"PYTHONPATH": str(HERE), "PYTHONUTF8": "1", "TMPDIR": folder}) as process, \
                    ExitStack() as cleanup:
                cleanup.callback(process.kill)
                started = process.stdout.readline().decode()
                self.assertRegex(started, r"^语音识别已启动：0\.0\.0\.0:\d+，用了 0 秒。替身。\n$")
                port = int(started.split("：")[1].split("，")[0].split(":")[1])

                def post(first):
                    with closing(HTTPConnection("127.0.0.1", port, timeout=5)) as connection:
                        connection.request("POST", "/transcribe", struct.pack("<4B", first, 0, 0, 0), {
                            "X-Momo": "local-voice", "Content-Type": "application/octet-stream",
                        })
                        response = connection.getresponse()
                        return response.status, response.read()

                status, body = post(0)
                self.assertEqual((status, json.loads(body)), (200, {"text": SECRET}))
                self.assertEqual(post(1), (503, b""))
                # A card that is gone ends the program, and Docker starts it again.
                with self.assertRaises(OSError):
                    post(2)
                rest, errors = process.communicate(timeout=5)
                self.assertEqual(process.returncode, 1)
            self.assertEqual(rest.decode(), "语音识别出错：识别失败\n语音识别出错：显卡没有响应，服务退出\n")
            self.assertEqual(errors, b"")
            self.assertEqual(list(Path(folder).iterdir()), [])


class AddressTests(unittest.TestCase):
    def test_only_this_machine_and_private_networks(self):
        for address in ("127.0.0.1", "0.0.0.0", "192.168.213.195", "10.0.0.8"):
            self.assertEqual(listen_address(address), address)
        for address in ("8.8.8.8", "::", "asr", ""):
            with self.assertRaises(Exception):
                listen_address(address)

    def test_the_mac_version_stays_on_this_machine(self):
        for arguments in (["--input", "--host", "0.0.0.0"], ["--backend", "cuda", "--input", "--speech", "1.7b"]):
            with patch("sys.argv", ["server.py", *arguments]), patch("server.Models") as models, \
                    redirect_stderr(StringIO()), self.assertRaises(SystemExit) as raised:
                main()
            self.assertEqual(raised.exception.code, 2)
            models.assert_not_called()

    def test_the_container_opens_no_port_to_the_outside(self):
        overlay = (HERE.parent / "server/compose.voice.yaml").read_text()
        self.assertNotIn("ports:", overlay)
        self.assertNotIn("network_mode", overlay)
        service = overlay.split("  asr-pull:")[0]
        self.assertIn("networks: [models]", service)
        self.assertEqual(service.count("networks:"), 1)
