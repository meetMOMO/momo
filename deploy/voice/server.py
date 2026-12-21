"""Loopback-only MLX and sherpa-onnx receiver for synthetic conversations. No media on disk."""

import argparse
import contextlib
import hashlib
import json
import math
import os
import resource
import select
import struct
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

SPEAKER_MODEL = {
    "campplus": "3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx",
    "eres2netv2": "3dspeaker_speech_eres2netv2_sv_zh-cn_16k-common.onnx",
}
# Pinned to the official k2-fsa/sherpa-onnx speaker-recongition-models assets.
SPEAKER_SHA256 = {
    "campplus": "53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b",
    "eres2netv2": "eda0bf86422a9725a3523d5a1d3d75dedf340664e0ba65cfc1c7b2a78b6cf0b5",
}
SPEAKER_DIM = 192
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


class InvalidSpeakerAudio(ValueError):
    pass


def checked_embedding(values):
    if (len(values) != SPEAKER_DIM or
            not all(type(value) in (int, float) and math.isfinite(value) for value in values) or
            not any(values)):
        raise ValueError("Invalid speaker embedding")
    return values


class Models:
    def __init__(self, directory, enable_input, speech, speaker=None):
        # All model files must already exist locally. Never fetch weights during a session.
        os.environ["HF_HUB_OFFLINE"] = "1"
        os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
        self.asr = self.tts = self.speaker = None
        self.speech = speech
        self.speaker_model = None
        if enable_input:
            from mlx_audio.stt import load

            path = (directory / "Qwen3-ASR-1.7B-8bit").resolve(strict=True)
            config = json.loads((path / "config.json").read_text())
            if config["model_type"] != "qwen3_asr" or config["quantization"]["bits"] != 8:
                raise ValueError("Unexpected ASR configuration")
            self.asr = load(str(path))
        if speaker is not None:
            if speaker not in SPEAKER_MODEL:
                raise ValueError("Unexpected speaker model")
            path = (directory / "speaker" / SPEAKER_MODEL[speaker]).resolve(strict=True)
            with path.open("rb") as source:
                if hashlib.file_digest(source, "sha256").hexdigest() != SPEAKER_SHA256[speaker]:
                    raise ValueError("Speaker model checksum mismatch")
            import sherpa_onnx

            config = sherpa_onnx.SpeakerEmbeddingExtractorConfig()
            config.model = str(path)
            config.provider = "cpu"
            config.num_threads = 2
            if not config.validate():
                raise ValueError("Invalid speaker model configuration")
            self.speaker = sherpa_onnx.SpeakerEmbeddingExtractor(config)
            if self.speaker.dim != SPEAKER_DIM:
                raise ValueError("Unexpected speaker embedding dimension")
            self.speaker_model = speaker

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

    def speaker_embedding(self, data):
        import numpy as np

        if self.speaker is None:
            raise ValueError("Speaker model is not loaded")
        if not 0 < len(data) <= MAX_BYTES or len(data) % 4:
            raise InvalidSpeakerAudio()
        samples = np.frombuffer(data, dtype="<f4")
        if not np.isfinite(samples).all() or not 0 < np.max(np.abs(samples)) <= 1:
            raise InvalidSpeakerAudio()
        stream = self.speaker.create_stream()
        stream.accept_waveform(16_000, samples)
        if not self.speaker.is_ready(stream):
            raise InvalidSpeakerAudio()
        return checked_embedding([float(value) for value in self.speaker.compute(stream)])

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
            "speaker": models.speaker_model,
        }).encode())

    def do_POST(self):
        self.close_connection = True
        self.started = False
        if not self.allowed():
            return self.finish_response(403)
        models = self.server.models
        asr = self.path == "/transcribe" and models.asr is not None
        tts = self.path == "/synthesize" and models.tts is not None
        speaker = self.path == "/speaker-embedding" and models.speaker is not None
        if not asr and not tts and not speaker:
            return self.finish_response(404)
        if speaker and (models.speaker_model not in SPEAKER_MODEL or
                        self.headers.get("X-Momo-Speaker-Model", models.speaker_model) != models.speaker_model):
            return self.finish_response(409)
        mime = "application/octet-stream" if asr or speaker else "application/json"
        if self.headers.get("Content-Type") != mime or "Transfer-Encoding" in self.headers:
            return self.finish_response(400)
        lengths = self.headers.get_all("Content-Length", [])
        if len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdecimal() or len(lengths[0]) > 10:
            return self.finish_response(400)
        pcm = embedding = None
        try:
            size = int(lengths[0])
            if not 0 < size <= (MAX_BYTES if asr or speaker else 32_000) or ((asr or speaker) and size % 4):
                return self.finish_response(400)
            if asr or speaker:
                pcm = bytearray(size)
                if self.rfile.readinto(pcm) != size or self.disconnected():
                    return
                if asr:
                    result = {"text": models.transcribe(pcm)}
                else:
                    embedding = models.speaker_embedding(pcm)
                    result = {"model": models.speaker_model, "embedding": checked_embedding(embedding)}
                if not self.disconnected():
                    self.finish_response(200, json.dumps(result, allow_nan=False, separators=(",", ":")).encode())
                return
            data = self.rfile.read(size)
            if len(data) != size or self.disconnected():
                return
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
        except InvalidSpeakerAudio:
            self.finish_response(400)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception:
            # An interrupted stream must not look like a complete WAV.
            if not self.started:
                self.finish_response(503)
        finally:
            if pcm is not None:
                pcm[:] = bytes(len(pcm))
            if isinstance(embedding, list):
                embedding.clear()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", type=Path, default=Path.home() / ".cache/momo-voice")
    parser.add_argument("--port", type=int, default=4876)
    parser.add_argument("--input", action="store_true")
    parser.add_argument("--speech", choices=MODEL)
    parser.add_argument("--speaker-model", choices=SPEAKER_MODEL)
    options = parser.parse_args()
    if not options.input and not options.speech and not options.speaker_model:
        parser.error("Enable --input, --speech or --speaker-model")
    start = time.perf_counter()
    models = Models(options.models, options.input, options.speech, options.speaker_model)
    print("coldStartMs", round((time.perf_counter() - start) * 1000))
    # Keep a single owner of the MLX stream. Concurrent requests wait in arrival order.
    with HTTPServer(("127.0.0.1", options.port), Handler) as server:
        server.models = models
        print(f"Momo local voice ready on 127.0.0.1:{server.server_port}", flush=True)
        # Suppress library diagnostics during inference, including traces with request data.
        try:
            with open(os.devnull, "w") as sink, contextlib.redirect_stdout(sink), contextlib.redirect_stderr(sink):
                server.serve_forever()
        except KeyboardInterrupt:
            print("peakMiB", round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 2**20))
            if models.asr is not None or models.tts is not None:
                import mlx.core as mx

                print("mlxPeakMiB", round(mx.get_peak_memory() / 2**20))


if __name__ == "__main__":
    main()
