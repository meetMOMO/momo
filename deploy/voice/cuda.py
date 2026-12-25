"""Qwen3-ASR 1.7B in its original precision on an NVIDIA card, with the official qwen-asr package (MOMO-US-410).

It shares the card with Ollama, so it starts only with a memory limit that it cannot exceed. Recordings stay in memory.
"""

import argparse
import hashlib
import os
import sys
import time
from http.server import ThreadingHTTPServer
from pathlib import Path
from socketserver import TCPServer

from turns import Dropped, Turns

MODEL = "Qwen3-ASR-1.7B"
REPOSITORY = "Qwen/" + MODEL
REVISION = "7278e1e70fe206f11671096ffdd38061171dd6e5"
# The files of that revision. Checked at every start, so it does not matter where a copy came from.
FILES = {
    "chat_template.json": "75a8cfca24f00de72d796fbfed6858fc9614ef3dabd8696684cc3bc03a9c58ff",
    "config.json": "2e74a751548b8ad7d7526d29365ad8144c345d8b412b1152d25dc6698452712f",
    "generation_config.json": "1da527824d81e07118facff437e03f2e24a23311e3bdeb2368973fe77e5f275c",
    "merges.txt": "8831e4f1a044471340f7c0a83d7bd71306a5b867e95fd870f74d0c5308a904d5",
    "model-00001-of-00002.safetensors": "a4cd1f1a04d90b757dc7f7dd26254e69a013b19e80efe590a83c6a3bde8608d6",
    "model-00002-of-00002.safetensors": "6e0b9d9e09e2e0238e7ef3cc8a484ab387e91b90f1900bedf88bc92d7929ccfc",
    "model.safetensors.index.json": "f994739fe38e5210b9e3e8ce6c6307315e2ceac3cb630e7b7414d69dce520f60",
    "preprocessor_config.json": "45e120a4eda2c20c5d7f2ea9354e63536bf35e27aa573fb7cdf78017b378770d",
    "tokenizer_config.json": "4942d005604266809309cabc9f4e9cb89ce855d59b14681fdc0e1cc62ea26c4c",
    "vocab.json": "ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910",
}
MIB = 2**20
RATE = 16_000
LONGEST_SECONDS = 90
# The two weight files, rounded up.
WEIGHTS_MIB = 4481
# The driver takes some for every program that uses the card, outside of what PyTorch can limit. Not measured yet.
DRIVER_MIB = 512
# Three times what fast speech needs in 90 seconds. A text that reaches it is cut off, and is refused instead.
MAX_TOKENS = 2048
REASONS = {
    "late": "等待和识别加起来超过 30 秒，已丢掉",
    "busy": "同时进来的录音太多，没有接",
    "out_of_memory": "显存不足",
    "truncated": "文字太长，没有识别完",
    "failed": "识别失败",
    "card_lost": "显卡没有响应，服务退出",
}


class NotStarted(Exception):
    pass


def parse_limit(text):
    text = (text or "").strip()
    if not text:
        raise NotStarted("没有填显存上限 MOMO_ASR_VRAM_MIB。它和千问共用一张显卡，要先定好最多用多少 MiB。")
    if not text.isascii() or not text.isdecimal():
        raise NotStarted("显存上限 MOMO_ASR_VRAM_MIB 要填整数，单位 MiB，例如 8192。")
    limit = int(text)
    if limit <= WEIGHTS_MIB + DRIVER_MIB:
        raise NotStarted(
            f"显存上限 {limit} MiB 太小。模型要 {WEIGHTS_MIB} MiB，驱动约 {DRIVER_MIB} MiB，识别时还要再用一些。"
        )
    return limit


def check_card(limit, free, total):
    if limit > total:
        raise NotStarted(f"显存上限 {limit} MiB 比整张显卡还大，显卡一共 {total} MiB。")
    # Free is read after the driver took its part.
    if limit - DRIVER_MIB > free:
        raise NotStarted(f"显卡现在只剩 {free} MiB，不够显存上限 {limit} MiB。请看是不是千问或别的程序占着。")


def verified(directory):
    path = directory / MODEL
    for name, expected in FILES.items():
        digest = hashlib.sha256()
        try:
            with (path / name).open("rb") as source:
                while block := source.read(MIB):
                    digest.update(block)
        except OSError:
            raise NotStarted(f"没有找到模型文件 {name}，先下载模型。") from None
        if digest.hexdigest() != expected:
            raise NotStarted(f"模型文件 {name} 和登记的不是同一份，重新下载。")
    return path


def window_attention(encoder):
    """The model was trained to listen in windows of 8 seconds. qwen-asr 0.0.6 builds the mask for that and never passes
    it on, so longer recordings can lose or repeat words: github.com/QwenLM/Qwen3-ASR/issues/213."""

    def add_mask(_, args, kwargs):
        if kwargs.get("attention_mask") is None:
            hidden_states, windows = args
            kwargs["attention_mask"] = encoder._prepare_attention_mask(hidden_states, windows)
        return args, kwargs

    for layer in encoder.layers:
        layer.register_forward_pre_hook(add_mask, with_kwargs=True)


def samples_of(pcm):
    import numpy as np

    samples = np.frombuffer(pcm, dtype="<f4")
    if not np.isfinite(samples).all():
        raise ValueError()
    # The package lengthens short pieces of a long recording to half a second, but not a short recording.
    return np.pad(samples, (0, max(0, RATE // 2 - len(samples))))


def noise(seconds):
    import numpy as np

    return np.random.default_rng(0).normal(0, 0.01, seconds * RATE).astype("<f4").tobytes()


class CardModels:
    # What the shared handler asks about. Reading aloud and speaker checks stay on the Mac.
    tts = speaker = speech = speaker_model = None

    def __init__(self, asr, torch):
        self.asr = asr
        self.torch = torch
        self.check = lambda: None
        window_attention(asr.model.thinker.audio_tower)
        generate = asr.model.generate

        def watched(**inputs):
            result = generate(**inputs, stopping_criteria=[self.step])
            if result.sequences.shape[1] - inputs["input_ids"].shape[1] >= inputs["max_new_tokens"]:
                raise Dropped("truncated")
            return result

        asr.model.generate = watched

    def step(self, *_, **__):
        # After every word piece. Raising leaves nothing behind, while stopping would return half a text.
        self.check()
        return False

    def transcribe(self, pcm, check):
        samples = samples_of(pcm)
        self.check = check
        try:
            return self.asr.transcribe((samples, RATE))[0].text.strip()
        except self.torch.OutOfMemoryError:
            raise Dropped("out_of_memory") from None
        except Dropped:
            raise
        except Exception:
            raise Dropped("failed" if self.card_works() else "card_lost") from None
        finally:
            self.check = lambda: None

    def card_works(self):
        # Some faults leave the card unusable until the program starts again. Then every later recording would fail too.
        try:
            return self.torch.ones(1, device="cuda:0").sum().item() == 1
        except self.torch.OutOfMemoryError:
            return True
        except Exception:
            return False

    def warm_up(self):
        """The longest recording there can be, so that a limit too small for it shows now and not with someone waiting.
        What it takes stays reserved, and Ollama sees it as taken."""
        end = time.monotonic() + 20

        def enough():
            if time.monotonic() >= end:
                raise Dropped("late")

        try:
            self.transcribe(noise(LONGEST_SECONDS), enough)
        except Dropped as dropped:
            # Noise has no words, so a text without an end says nothing about the card.
            if dropped.reason not in ("late", "truncated"):
                raise


def load(directory, limit_text):
    limit = parse_limit(limit_text)
    # Never fetch anything while recordings come in.
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
    import torch

    if not torch.cuda.is_available():
        raise NotStarted("没有找到能用的 NVIDIA 显卡。请检查驱动和 nvidia-container-toolkit。")
    free, total = (value // MIB for value in torch.cuda.mem_get_info(0))
    check_card(limit, free, total)
    path = verified(directory)
    from qwen_asr import Qwen3ASRModel

    # From here on PyTorch refuses to take more, however much is free. Ollama keeps the rest.
    torch.cuda.set_per_process_memory_fraction((limit - DRIVER_MIB) / total, 0)
    too_small = f"显存上限 {limit} MiB 太小，装不下模型和一段 90 秒的录音。调大 MOMO_ASR_VRAM_MIB。"
    try:
        models = CardModels(
            Qwen3ASRModel.from_pretrained(
                str(path),
                dtype=torch.bfloat16,
                device_map="cuda:0",
                max_inference_batch_size=1,
                max_new_tokens=MAX_TOKENS,
            ),
            torch,
        )
        models.warm_up()
    except torch.OutOfMemoryError:
        raise NotStarted(too_small) from None
    except Dropped as dropped:
        if dropped.reason == "out_of_memory":
            raise NotStarted(too_small) from None
        raise NotStarted(f"试识别没有成功：{REASONS[dropped.reason]}。") from None
    used = torch.cuda.memory_reserved(0) // MIB
    return models, f"显存上限 {limit} MiB，试识别后占用 {used} MiB，另给驱动留了 {DRIVER_MIB} MiB。"


class Server(ThreadingHTTPServer):
    # One thread for each request, so the health check never stands in line.
    daemon_threads = True
    request_queue_size = 64

    def server_bind(self):
        # HTTPServer also looks up a name for the address. Nothing uses it, and on some machines it takes many seconds.
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address

    def handle_error(self, request, client_address):
        # Someone hanging up is no error. The rest is named without details.
        if not isinstance(sys.exc_info()[1], OSError):
            self.turns.report("failed")


def run(options, handler, loader=load):
    # Our own lines keep this copy of the output. Everything else is cut off before the first recording comes in.
    lines = os.fdopen(os.dup(1), "w", buffering=1, encoding="utf-8")

    def report(reason):
        print("语音识别出错：" + REASONS[reason], file=lines)
        if reason == "card_lost":
            # Docker starts it again.
            os._exit(1)

    begun = time.monotonic()
    try:
        models, summary = loader(options.models, options.vram_mib)
    except NotStarted as refusal:
        print(f"语音识别没有启动：{refusal}", file=lines)
        return 1
    with Server((options.host, options.port), handler) as server:
        server.models = models
        server.turns = Turns(report=report)
        seconds = round(time.monotonic() - begun)
        print(f"语音识别已启动：{options.host}:{server.server_port}，用了 {seconds} 秒。{summary}", file=lines)
        sys.stdout.flush()
        sys.stderr.flush()
        # The descriptors themselves, because native libraries do not go through Python.
        nowhere = os.open(os.devnull, os.O_WRONLY)
        os.dup2(nowhere, 1)
        os.dup2(nowhere, 2)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            return 0


def download(directory):
    from huggingface_hub import snapshot_download

    snapshot_download(REPOSITORY, revision=REVISION, local_dir=directory / MODEL, allow_patterns=list(FILES))
    verified(directory)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="下载 Qwen3-ASR 1.7B，并核对是不是登记的那一份")
    parser.add_argument("--models", type=Path, required=True)
    try:
        download(parser.parse_args().models)
    except NotStarted as problem:
        raise SystemExit(str(problem)) from None
    print("模型已下载，和登记的是同一份。")
