"""Compare the two preset voices using one made-up sentence. Playback requires --listen."""

import argparse
from pathlib import Path
import time

from server import Models


def audition():
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", type=Path, default=Path.home() / ".cache/momo-voice")
    parser.add_argument("--listen", action="store_true")
    args = parser.parse_args()
    models = Models(args.models, False, "1.7b")
    for voice in ("Serena", "Vivian"):
        start = time.perf_counter()
        stream = models.synthesize("周五和 Alex 一起去看展。", "warm", voice)
        rate, first = next(stream)
        elapsed = round((time.perf_counter() - start) * 1000)
        audio = first + b"".join(block for _, block in stream)
        print(voice, "firstBytesMs", elapsed, "samples", len(audio) // 2, flush=True)
        if args.listen:
            import numpy as np
            import sounddevice

            sounddevice.play(np.frombuffer(audio, dtype="<i2"), rate, blocking=True)


if __name__ == "__main__":
    audition()
