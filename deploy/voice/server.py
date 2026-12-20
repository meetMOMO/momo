"""Loopback-only MLX receiver for synthetic conversations. No audio or text on disk."""

import argparse
import contextlib
import json
import os
import resource
import select
import struct
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

MODEL = {
    "1.7b": "Qwen3-TTS-12Hz-1.7B-CustomVoice-6bit",
    "0.6b": "Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit",
}
STYLE = {
    "warm": "温暖、自然、亲切，像在轻松聊天。",
    "bright": "轻快、带着微笑，替对方高兴，避免夸张。",
    "gentle": "温和、平静，稍微放慢语速，停顿自然。",
}
MAX_BYTES = 90 * 16_000 * 4


class Models:
    def __init__(self, directory, enable_input, speech):
        # All model files must already exist locally. Never fetch weights during a session.
        os.environ["HF_HUB_OFFLINE"] = "1"
        os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
        self.asr = self.tts = None
        self.speech = speech
        if enable_input:
            from mlx_audio.stt import load

            path = (directory / "Qwen3-ASR-1.7B-8bit").resolve(strict=True)
            config = json.loads((path / "config.json").read_text())
            if config["model_type"] != "qwen3_asr" or config["quantization"]["bits"] != 8:
                raise ValueError("Unexpected ASR configuration")
            self.asr = load(str(path))
        if speech:
            from mlx_audio.tts.utils import load_model

            path = (directory / MODEL[speech]).resolve(strict=True)
            config = json.loads((path / "config.json").read_text())
            expected = ("1b7", 6) if speech == "1.7b" else ("0b6", 8)
            if (
                config["tts_model_type"] != "custom_voice"
                or (config["tts_model_size"], config["quantization"]["bits"]) != expected
            ):
                raise ValueError("Unexpected TTS configuration")
            self.tts = load_model(str(path))

    def transcribe(self, data):
        import numpy as np

        samples = np.frombuffer(data, dtype="<f4")
        if not np.isfinite(samples).all():
            raise ValueError()
        return self.asr.generate(samples, verbose=False).text.strip()

    def synthesize(self, text, tone, speaker="Serena"):
        for part in self.tts.generate_custom_voice(
            text=text,
            speaker=speaker,
            language="auto",
            instruct=STYLE[tone] if self.speech == "1.7b" else None,
            stream=True,
            streaming_interval=0.32,
            verbose=False,
        ):
            block = pcm32(part.audio)
            if block:
                yield part.sample_rate, block


def pcm32(audio):
    import numpy as np

    # Float32 rounds INT32_MAX up to 2**31. Saturate in float64 before casting.
    samples = np.asarray(audio, dtype=np.float32).reshape(-1)
    if not np.isfinite(samples).all():
        raise ValueError("Invalid speech samples")
    scaled = np.rint(samples.astype(np.float64) * 2**31)
    return np.clip(scaled, -(2**31), 2**31 - 1).astype("<i4").tobytes()


def wav_header(rate):
    # Streaming PCM32, mono. Unknown lengths until the HTTP stream ends.
    return struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF", 0xFFFFFFFF, b"WAVE", b"fmt ", 16, 1, 1,
        rate, rate * 4, 4, 32, b"data", 0xFFFFFFFF,
    )


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 10

    def log_message(self, *args):
        pass

    def finish_response(self, code, data=b""):
        self.send_response(code)
        self.send_header("Connection", "close")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def disconnected(self):
        # Connection: close, no pipelining. After reading the full request a readable socket
        # indicates disconnection. Stop the generator instead of finishing cancelled audio.
        return bool(select.select([self.connection], [], [], 0)[0])

    def stream(self, parts):
        rate, first = next(parts)
        self.send_response(200)
        self.send_header("Connection", "close")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Transfer-Encoding", "chunked")
        self.end_headers()
        self.started = True

        def write(block):
            self.wfile.write(b"%x\r\n" % len(block) + block + b"\r\n")

        write(wav_header(rate) + first)
        while not self.disconnected():
            part = next(parts, None)
            if part is None:
                self.wfile.write(b"0\r\n\r\n")
                return
            write(part[1])

    def allowed(self):
        return self.headers.get("X-Momo") == "local-voice" and "Origin" not in self.headers

    def do_GET(self):
        self.close_connection = True
        if not self.allowed():
            return self.finish_response(403)
        if self.path != "/health/ready":
            return self.finish_response(404)
        models = self.server.models
        return self.finish_response(200, json.dumps({
            "service": "momo-local-voice",
            "input": models.asr is not None,
            "speech": models.speech if models.tts is not None else None,
        }).encode())

    def do_POST(self):
        self.close_connection = True
        self.started = False
        if not self.allowed():
            return self.finish_response(403)
        models = self.server.models
        asr = self.path == "/transcribe" and models.asr is not None
        tts = self.path == "/synthesize" and models.tts is not None
        if not asr and not tts:
            return self.finish_response(404)
        mime = "application/octet-stream" if asr else "application/json"
        if self.headers.get("Content-Type") != mime or "Transfer-Encoding" in self.headers:
            return self.finish_response(400)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= (MAX_BYTES if asr else 32_000) or (asr and size % 4):
                return self.finish_response(400)
            data = self.rfile.read(size)
            if len(data) != size or self.disconnected():
                return
            if asr:
                text = models.transcribe(data)
                return self.finish_response(200, json.dumps({"text": text}).encode())
            body = json.loads(data)
            if (
                not isinstance(body, dict)
                or set(body) not in ({"text", "tone", "model"}, {"text", "tone", "model", "voice"})
                or body["model"] != models.speech
                or body["tone"] not in STYLE
                or body.get("voice", "Serena") not in ("Serena", "Vivian")
                or not isinstance(body["text"], str)
                or not body["text"].strip()
                or len(body["text"]) > 4000
            ):
                return self.finish_response(400)
            voice = body.get("voice")
            parts = (
                models.synthesize(body["text"], body["tone"], voice)
                if voice
                else models.synthesize(body["text"], body["tone"])
            )
            with contextlib.closing(parts) as parts:
                self.stream(parts)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception:
            # An interrupted stream must not look like a complete WAV.
            if not self.started:
                self.finish_response(503)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", type=Path, default=Path.home() / ".cache/momo-voice")
    parser.add_argument("--input", action="store_true")
    parser.add_argument("--speech", choices=MODEL)
    options = parser.parse_args()
    if not options.input and not options.speech:
        parser.error("Enable --input and/or --speech")
    start = time.perf_counter()
    models = Models(options.models, options.input, options.speech)
    print("coldStartMs", round((time.perf_counter() - start) * 1000))
    # Keep a single owner of the MLX stream. Concurrent requests wait in arrival order.
    with HTTPServer(("127.0.0.1", 4876), Handler) as server:
        server.models = models
        print("Momo local voice ready on 127.0.0.1:4876", flush=True)
        # Suppress library diagnostics during inference, including traces with request data.
        try:
            with open(os.devnull, "w") as sink, contextlib.redirect_stdout(sink), contextlib.redirect_stderr(sink):
                server.serve_forever()
        except KeyboardInterrupt:
            import mlx.core as mx

            print("peakMiB", round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 2**20))
            print("mlxPeakMiB", round(mx.get_peak_memory() / 2**20))


if __name__ == "__main__":
    main()
