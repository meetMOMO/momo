"""Opt-in 306 browser test. Send synthetic WAVs over a private pipe only, never to a file or stdout."""

import base64
import io
import json
import os
import resource
import select
import sys
import wave
from pathlib import Path

from server import Handler, LocalServer, Models, SPEAKER_MODEL
from speaker_trial import ENROLL, RATE, SELF, synthesize

# The three enrollment prompts never appear in the call. All five call probes are new to this trial.
CALL = (
    (SELF, "我已经不住在苏州了，现在住杭州。"),
    ("com.apple.eloquence.zh-CN.Eddy", "我还在苏州工作，今天下午要去上班。"),
    (SELF, "周末我和Alex去看电影。"),
    (SELF, "The library opens at nine every morning."),
    (SELF, "We had a very nice walk in the park after breakfast."),
)


def wav(samples):
    stream = io.BytesIO()
    with wave.open(stream, "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(RATE)
        output.writeframes((samples.clip(-1, 1) * 32767).round().astype("<i2").tobytes())
    return base64.b64encode(stream.getvalue()).decode("ascii")


def main():
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    if len(sys.argv) != 2 or sys.argv[1] not in SPEAKER_MODEL or os.environ.get("MOMO_TEST_SPEAKER_WEB") != sys.argv[1]:
        raise SystemExit("Start from the opted-in browser spec")
    root = Path(os.getenv("MOMO_VOICE_MODELS", Path.home() / ".cache/momo-voice"))
    with LocalServer(("127.0.0.1", 0), Handler) as http:
        http.models = Models(root, True, None, speaker=sys.argv[1])
        prompts = [(SELF, text) for text in ENROLL] + list(CALL)
        with os.fdopen(3, "w") as pipe:
            json.dump({"port": http.server_port, "clips": [wav(samples) for samples in synthesize(prompts)]}, pipe)
        # EOF when the browser test exits also stops this isolated receiver.
        http.timeout = 0.5
        while not select.select([sys.stdin], [], [], 0)[0]:
            http.handle_request()


if __name__ == "__main__":
    main()
