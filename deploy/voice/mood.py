"""How a recording sounds, by SenseVoiceSmall on the processor (MOMO-US-021).

Speech recognition of our own gives only the text. This listens to the same recording at the same time, so nobody waits
for it. It is a guess, and whatever goes wrong here only means that the reply goes by the words.
"""

import hashlib
from concurrent.futures import ThreadPoolExecutor

MODEL = "SenseVoiceSmall-int8"
# From the archive sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17 of the official k2-fsa/sherpa-onnx releases.
FILES = {
    "model.int8.onnx": "c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51",
    "tokens.txt": "f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc",
}
RATE = 16_000
# The end of a long recording is the closest to how somebody feels now.
LONGEST = 30 * RATE
# Its own names. Anything else, such as EMO_UNKNOWN, is no answer.
MOODS = {
    "<|NEUTRAL|>": "neutral",
    "<|HAPPY|>": "happy",
    "<|SAD|>": "sad",
    "<|ANGRY|>": "angry",
    "<|FEARFUL|>": "fearful",
    "<|DISGUSTED|>": "disgusted",
    "<|SURPRISED|>": "surprised",
}


class Moods:
    def __init__(self, directory):
        path = (directory / MODEL).resolve(strict=True)
        for name, expected in FILES.items():
            with (path / name).open("rb") as source:
                if hashlib.file_digest(source, "sha256").hexdigest() != expected:
                    raise ValueError("Mood model checksum mismatch")
        import sherpa_onnx

        self.model = sherpa_onnx.OfflineRecognizer.from_sense_voice(
            model=str(path / "model.int8.onnx"), tokens=str(path / "tokens.txt"), num_threads=2, use_itn=False
        )
        self.thread = ThreadPoolExecutor(1)

    def hear(self, pcm):
        try:
            import numpy as np

            samples = np.frombuffer(pcm, dtype="<f4")[-LONGEST:]
            if not np.isfinite(samples).all():
                return None
            stream = self.model.create_stream()
            stream.accept_waveform(RATE, samples)
            self.model.decode_stream(stream)
            return MOODS.get(stream.result.emotion)
        except Exception:
            return None

    def begin(self, pcm):
        """Listens on its own thread. Ask for the result before the recording is wiped."""
        return self.thread.submit(self.hear, pcm).result
