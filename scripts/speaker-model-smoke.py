"""Probe the opt-in speaker receiver with in-memory tones. Run speaker_trial.py for speech trials."""

import argparse
import json
import math
import os
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "deploy" / "voice"))
from speaker_trial import DIM, RATE, SPEAKER_MODEL, Receiver, measure


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", type=Path, default=Path(os.getenv("MOMO_VOICE_MODELS", Path.home() / ".cache/momo-voice")))
    parser.add_argument("--model", choices=[*SPEAKER_MODEL, "both"], default="both")
    args = parser.parse_args()
    output = []
    try:
        import numpy  # Load the same PCM dependency before timing every model.
        from contextlib import closing

        for name in SPEAKER_MODEL if args.model == "both" else [args.model]:
            with closing(Receiver(args.models, name)) as receiver:
                timings = []
                for phase in (0.0, 0.2, 0.4):
                    data = struct.pack(f"<{RATE}f", *(0.2 * math.sin(2 * math.pi * 180 * i / RATE + phase) for i in range(RATE)))
                    vector, elapsed = measure(receiver, data)
                    if isinstance(vector, str) or len(vector) != DIM:
                        raise ValueError("No valid embedding")
                    timings.append(elapsed)
                output.append({"model": name, "embeddingDimensions": [DIM], "loadMs": receiver.load_ms,
                               "firstEmbeddingMs": timings[0], "embeddingMs": timings})
    except (ImportError, EOFError, OSError, RuntimeError, ValueError):
        parser.error("Install NumPy and sherpa-onnx and check that the expected local model files are available.")
    print(json.dumps(output, allow_nan=False))


if __name__ == "__main__":
    main()
