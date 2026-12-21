"""Probe a running local 1.7B receiver with synthetic speech. Emit counts only."""

from contextlib import closing
from http.client import HTTPConnection
import json
import struct


def check(condition):
    if not condition:
        raise ValueError("Unexpected receiver response")


def probe(port=4876, text="窗台上的小猫正在晒太阳。"):
    counts = {"noStore": 0, "pcm32": 0, "completed": 0, "cancelled": 0, "rejected": 0, "recovered": 0}
    for action in ("normal", "cancel", "reject", "recover"):
        body = json.dumps({
            "model": "0.6b" if action == "reject" else "1.7b",
            "tone": "warm",
            "text": text,
        })
        with closing(HTTPConnection("127.0.0.1", port, timeout=90)) as client:
            client.request("POST", "/synthesize", body, {
                "X-Momo": "local-voice", "Content-Type": "application/json",
            })
            with client.getresponse() as response:
                check(response.getheader("Cache-Control") == "no-store")
                counts["noStore"] += 1
                if action == "reject":
                    check(response.status == 400 and response.read(1) == b"")
                    counts["rejected"] += 1
                    continue
                check(response.status == 200 and response.getheader("Content-Type") == "audio/wav")
                check(response.getheader("Transfer-Encoding") == "chunked")
                check(struct.unpack("<4sI4s4sIHHIIHH4sI", response.read(44)) == (
                    b"RIFF", 0xFFFFFFFF, b"WAVE", b"fmt ", 16, 1, 1,
                    24_000, 96_000, 4, 32, b"data", 0xFFFFFFFF,
                ))
                counts["pcm32"] += 1
                if action == "cancel":
                    # Close both response and connection on the first sample, without draining the stream.
                    check(len(response.read(4)) == 4)
                    counts["cancelled"] += 1
                    continue
                size = 0
                nonzero = False
                while block := response.read(32_768):
                    size += len(block)
                    nonzero = nonzero or any(block)
                check(nonzero and size % 4 == 0)
                counts["completed"] += 1
                if action == "recover":
                    counts["recovered"] += 1
    return counts


if __name__ == "__main__":
    try:
        print(json.dumps(probe()))
    except Exception:
        print(json.dumps({"failed": 1}))
        raise SystemExit(1) from None
