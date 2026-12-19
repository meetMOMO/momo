"""Round-trip synthetic speech entirely in RAM. Keep only timing and match counts."""

from http.client import HTTPConnection
import json
import re
from time import perf_counter

import numpy as np


def submit(path, mime, data):
    client = HTTPConnection("127.0.0.1", 4876, timeout=90)
    client.request("POST", path, body=data, headers={"X-Momo": "local-voice", "Content-Type": mime})
    response = client.getresponse()
    if response.status != 200:
        raise RuntimeError("Local voice receiver unavailable")
    return response


def normalize(text):
    return re.sub(r"[^a-z0-9\u4e00-\u9fff]", "", text.lower())


def run(number, text, tone):
    start = perf_counter()
    data = json.dumps({"text": text, "tone": tone, "model": "1.7b"})
    response = submit("/synthesize", "application/json", data)
    header = response.read(44)
    if header[:4] != b"RIFF" or int.from_bytes(header[24:28], "little") != 24_000:
        raise RuntimeError("Unexpected speech format")
    first = response.read(240)
    ready = perf_counter()
    pcm = np.frombuffer(first + response.read(), dtype="<i2").astype(np.float32) / 32768.0
    finished = perf_counter()
    samples = np.interp(np.arange(0, len(pcm), 1.5), np.arange(len(pcm)), pcm).astype("<f4")
    result = json.load(submit("/transcribe", "application/octet-stream", samples.tobytes()))
    recognized = perf_counter()
    matched = normalize(result["text"]) == normalize(text)
    print(json.dumps({
        "id": number,
        "firstBytesMs": round((ready - start) * 1000),
        "synthesisMs": round((finished - start) * 1000),
        "asrMs": round((recognized - finished) * 1000),
        "match": matched,
    }), flush=True)
    return matched


if __name__ == "__main__":
    results = [
        run(1, "我已经不住在苏州了，现在住杭州。", "gentle"),
        run(2, "My name is Alex. I like photography.", "bright"),
        run(3, "我和 Alex 周五去杭州。", "warm"),
    ]
    raise SystemExit(0 if all(results) else 1)
