"""Offline MOMO-US-306 comparison. No microphone, service calls or audio files."""

import argparse
import hashlib
import itertools
import json
import math
import os
import platform
import struct
import subprocess
import sys
import time
from pathlib import Path

from server import Models, SPEAKER_DIM as DIM, SPEAKER_MODEL, SPEAKER_SHA256

RATE = 16_000
TIMEOUT_MS = 30_000
# macOS built-in voices only. AVSpeechSynthesizer.write emits mono buffers without playing them.
# Frame the pipe with sample rate and frame count. There is no temporary sound file.
SYNTH = r"""
import AVFoundation
import Foundation
let requests = try JSONDecoder().decode([[String]].self, from: Data(CommandLine.arguments.last!.utf8))
let synth = AVSpeechSynthesizer()
let output = FileHandle.standardOutput
var index = 0
func next() {
    if index == requests.count { exit(0) }
    let pair = requests[index]
    guard let voice = AVSpeechSynthesisVoice(identifier: pair[0]) else { exit(1) }
    let utterance = AVSpeechUtterance(string: pair[1])
    utterance.voice = voice
    var samples = Data()
    var rate: UInt32 = 0
    synth.write(utterance) { buffer in
        guard let pcm = buffer as? AVAudioPCMBuffer else { exit(1) }
        if pcm.frameLength == 0 {
            guard !samples.isEmpty else { exit(1) }
            var header = [rate.littleEndian, UInt32(samples.count / 4).littleEndian]
            header.withUnsafeBytes { output.write(Data($0)) }
            output.write(samples)
            DispatchQueue.main.async { index += 1; next() }
            return
        }
        guard let channels = pcm.floatChannelData, pcm.format.channelCount == 1 else { exit(1) }
        rate = UInt32(pcm.format.sampleRate)
        samples.append(Data(bytes: channels[0], count: Int(pcm.frameLength) * 4))
    }
}
next()
RunLoop.current.run()
"""

SELF = "com.apple.voice.compact.zh-CN.Tingting"
DEV_OTHERS = ("com.apple.voice.super-compact.zh-TW.Meijia", "com.apple.eloquence.zh-CN.Sandy")
OTHERS = tuple("com.apple.eloquence.zh-CN." + name for name in ("Eddy", "Flo", "Grandma", "Reed", "Rocko"))
ENROLL = (
    "今天下午我们去海边买几张明信片。",
    "I am learning to paint the different shades of the sky.",
    "星期三我和Alex一起去看了一场电影。",
)
DEV_SELF = (
    "窗外的花开了，我们去散散步。", "妈妈说今天晚饭吃饺子。",
    "Tomorrow we will ride the bus to the garden.", "I am looking for a book about the ocean.",
    "周二和Tom一起吃了午饭。", "我在练习唱这首新歌，叫Blue Moon。",
)
DEV_OTHER = (
    "我今天在图书馆买到了一本新书。", "周五晚上要去车站接一位朋友。",
    "I left my umbrella by the window.", "Would you like a cup of tea this evening?",
    "我家小猫的名字叫Lily。", "明天上午的meeting改到下午了。",
)


def synthesize(prompts):
    import numpy as np

    result = subprocess.run(
        ["/usr/bin/swift", "-", json.dumps(prompts, ensure_ascii=False)], input=SYNTH.encode(),
        capture_output=True, check=True, timeout=120,
    )
    offset = 0
    for _ in prompts:
        rate, frames = struct.unpack_from("<II", result.stdout, offset)
        offset += 8
        if rate not in (RATE, 22_050, 24_000, 44_100, 48_000) or not 0 < frames <= rate * 90:
            raise ValueError("Unexpected offline voice format")
        samples = np.frombuffer(result.stdout, dtype="<f4", offset=offset, count=frames)
        offset += frames * 4
        if rate != RATE:
            samples = np.interp(np.arange(0, frames, rate / RATE), np.arange(frames), samples)
        yield samples.astype("<f4")
    if offset != len(result.stdout):
        raise ValueError("Unexpected trailing speech buffers")


def normalize(values):
    if len(values) != DIM or not all(math.isfinite(value) for value in values):
        raise ValueError("Invalid embedding")
    norm = math.sqrt(sum(value * value for value in values))
    if not math.isfinite(norm) or norm < 1e-9:
        raise ValueError("Invalid norm")
    return [value / norm for value in values]


def centroid(vectors):
    if len(vectors) != 3:
        raise ValueError("Three enrollment samples required")
    return normalize([sum(column) / 3 for column in zip(*vectors, strict=True)])


def cosine(left, right):
    return max(-1.0, min(1.0, sum(a * b for a, b in zip(left, right, strict=True))))


def pairwise_minimum(vectors):
    return min(cosine(left, right) for left, right in itertools.combinations(vectors, 2))


def calibrate(positive, negative, consistency):
    if len(positive) != len(DEV_SELF) or len(negative) != len(DEV_OTHER):
        raise ValueError("Incomplete calibration")
    if not all(-1 <= score <= 1 for score in positive + negative):
        raise ValueError("Invalid similarity")
    # Split the clearance between the two classes into thirds, with a central abstention band.
    low = max(negative)
    high = min(positive)
    reject = round(low + (high - low) / 3, 4)
    accept = round(high - (high - low) / 3, 4)
    if not low < reject < accept < high:
        raise ValueError("No separating interval on calibration clips")
    # The UI also checks each new enrollment against *single* earlier utterances. The centroid
    # is often more stable than a single utterance. Calibrate this guard on development voices only.
    if not 0 < consistency <= 1:
        raise ValueError("Inconsistent development speaker")
    return {"reject": min(reject, round(0.9 * consistency, 4)), "accept": accept}


def classify(similarity, thresholds):
    if similarity >= thresholds["accept"]:
        return "self"
    if similarity <= thresholds["reject"]:
        return "other"
    return "uncertain"


def load_model(root, name):
    # The receiver checks the exact model digest and dimension before exposing the extractor.
    start = time.perf_counter()
    model = Models(root, False, None, speaker=name)
    return model, (time.perf_counter() - start) * 1000


# None of these utterances or bystander voices appear in the calibration material.
PROBES = {
    "zh": (
        "家里的猫今天第一次爬上了书架。", "我想带相机去拍一组落日。", "昨天我们沿着山脚走了两个小时。",
        "明天我会早点起床去看日出。", "午后的阳光照在爷爷的摇椅上。", "刚刚在客厅找到一把旧吉他。",
        "周五想去码头看看夜景。", "今天试着种了几棵小番茄。", "这周末打算换一副新眼镜。",
        "昨晚在体育场看了场篮球比赛。",
    ),
    "en": (
        "My sister left a letter on the kitchen table.", "We will meet at the market after work.",
        "I saved the last orange for my brother.", "I just finished my first painting class.",
        "The old bridge looks wonderful in the snow.", "A small bird flew across the garden.",
        "There is a blue cup on my desk at home.", "I am going for a walk before dinner.",
        "We ordered fresh bread and a bowl of soup.", "The window next to the door is open.",
    ),
    "mixed": (
        "明天我和Kevin约了去逛书店。", "这个周末有场basketball比赛。", "我在学做一种新的sandwich。",
        "今天早上收到Rose发的邮件。", "这个月的report我已经完成了。", "明天下午有个很小的party。",
        "我想订一张去London的机票。", "今天在公园看到Mike练习跑步。", "我们在学用英文说good morning。",
        "昨天和同学聊到了那个new album。",
    ),
    "otherNear": (
        "我上个月从杭州搬到了南京。", "门口那条小河里有几只鸭子。", "今天晚上的聚餐已经定好位置了。",
        "最近开始学做简单的点心。", "我在阳台上放了一把新椅子。", "星期六我们要参加朋友的婚礼。",
        "这张照片是我爸爸年轻时拍的。", "今天天气很好适合晒被子。", "白色的鞋子已经洗干净了。",
        "厨房的冰箱里还有些牛奶。", "孩子们放学后在广场玩耍。", "我最喜欢春天刚开的桃花。",
        "清晨走在街上闻到了面包的香味。", "小朋友们准备了一段舞蹈。", "公园南门有个新的停车场。",
    ),
    "otherFar": (
        "大雨停了以后天边出现了彩虹。", "我坐高铁出发去上海开会。", "晚饭后打算收拾一下储藏室。",
        "今早刚跑过一场马拉松。", "我们坐在树下看蚂蚁搬家。", "今天的午饭我准备了两道菜。",
        "我出门的时候忘了拿钥匙。", "隔壁的孩子在练习拉小提琴。", "我的朋友在学校教数学。",
        "周四晚上我们一起去打羽毛球。", "过两个路口就能看到那座大楼。", "我这次旅行带了两件外套。",
        "昨天的晚霞一直持续到七点。", "公司楼下有一家新开的超市。", "今天早上我们在车站集合。",
    ),
}
GROUPS = {"zh": 10, "en": 10, "mixed": 10, "otherNear": 15, "otherFar": 15}
ROOM = {**GROUPS, "short": 10, "overlap": 10, "playback": 10}


def layout(consented):
    counts = {"enroll": 3, "devSelf": 6, "devOther": 6, **(ROOM if consented else GROUPS)}
    return [(group, f"{group}-{n:02}") for group, count in counts.items() for n in range(1, count + 1)]


def synthetic_clips():
    development = [(SELF, text) for text in ENROLL + DEV_SELF]
    development.extend((DEV_OTHERS[i % len(DEV_OTHERS)], text) for i, text in enumerate(DEV_OTHER))
    probes = [
        (OTHERS[i % len(OTHERS)] if group.startswith("other") else SELF, text)
        for group, texts in PROBES.items() for i, text in enumerate(texts)
    ]
    if {group: len(rows) for group, rows in PROBES.items()} != GROUPS:
        raise ValueError("Incomplete holdout")
    if len({text for _, text in development + probes}) != len(development) + len(probes):
        raise ValueError("Reused sentence")
    for samples in synthesize(development):
        yield samples.tobytes()
    # The consumer freezes both sets of thresholds before requesting the first evaluation clip.
    for index, samples in enumerate(synthesize(probes)):
        if index >= len(probes) - GROUPS["otherFar"]:
            samples *= 0.2  # Attenuation, not a real far-field measurement.
        yield samples.tobytes()


def consented_clips(source):
    """Accept ordered packets from a pipe. Absent detections are explicit and never count as rejections."""
    for _, expected in layout(True):
        line = source.readline(128)
        if not line:
            return
        header = json.loads(line)
        if (not isinstance(header, dict) or set(header) != {"id", "frames"} or header["id"] != expected
                or type(header["frames"]) is not int or not 0 <= header["frames"] <= 90 * RATE):
            raise ValueError("Invalid packet")
        size = header["frames"] * 4
        data = source.read(size)
        if len(data) != size:
            return
        yield data
    if source.read(1):
        raise ValueError("Extra input")


def _worker(channel, root, name):
    # Keep the receiver resident. A stalled native inference can be terminated without touching any service.
    try:
        model, load_ms = load_model(root, name)
        channel.send(load_ms)
        while True:
            audio = channel.recv_bytes()
            if not audio:
                return
            try:
                channel.send(normalize(model.speaker_embedding(audio)))
            except (ValueError, RuntimeError):
                channel.send(None)
            finally:
                del audio
    except (OSError, EOFError, ImportError, RuntimeError, ValueError):
        pass
    finally:
        channel.close()


class Receiver:
    def __init__(self, root, name):
        import multiprocessing

        context = multiprocessing.get_context("spawn")
        self.channel, child = context.Pipe()
        self.worker = context.Process(target=_worker, args=(child, root, name), daemon=True)
        self.worker.start()
        child.close()
        try:
            self.load_ms = self.receive()
        except BaseException:
            self.close()
            raise

    def receive(self):
        if not self.channel.poll(TIMEOUT_MS / 1000):
            self.close()
            raise TimeoutError()
        return self.channel.recv()

    def embed(self, data):
        self.channel.send_bytes(data)
        values = self.receive()
        if values is None:
            raise ValueError("Invalid clip")
        return values

    def close(self):
        self.channel.close()
        self.worker.join(timeout=0.5)
        if self.worker.is_alive():
            self.worker.terminate()
            self.worker.join(timeout=1)


def measure(receiver, data, reference=None, thresholds=None):
    # Include transfer, input validation, feature extraction, model, normalization and decision.
    start = time.perf_counter()
    try:
        import numpy as np

        samples = np.frombuffer(data, dtype="<f4")
        if (not np.isfinite(samples).all() or len(samples) < 0.8 * RATE
                or np.mean(np.square(samples, dtype="f8")) < 0.006 ** 2):
            value = "invalid"
        else:
            vector = receiver.embed(data)
            value = vector if reference is None else classify(cosine(reference, vector), thresholds)
    except TimeoutError:
        value = "timeout"
    except (EOFError, OSError, RuntimeError, ValueError):
        value = "error"
    elapsed = (time.perf_counter() - start) * 1000
    return ("timeout" if elapsed >= TIMEOUT_MS else value), elapsed


def p95(timings):
    if not timings or any(value is None or not math.isfinite(value) or value < 0 for value in timings):
        return None
    return sorted(timings)[math.ceil(0.95 * len(timings)) - 1]


def summarize(rows, groups):
    from collections import Counter

    if [row["id"] for row in rows] != [f"{g}-{n:02}" for g, count in groups.items() for n in range(1, count + 1)]:
        raise ValueError("Missing or reordered decisions")
    totals = {group: dict(Counter(row["decision"] for row in rows if row["group"] == group)) for group in groups}
    accepted = sum(totals[key].get("self", 0) for key in ("zh", "en", "mixed"))
    false_accepts = sum(totals[key].get("self", 0) for key in ("otherNear", "otherFar"))
    errors = [row["id"] for row in rows if row["decision"] not in ("self", "other", "uncertain")]
    # A missing or failed measurement cannot make the latency look better.
    latency = None if errors else p95([row["ms"] for row in rows])
    return {
        "decisions": totals, "selfAccepted": accepted, "selfNotAccepted": 30 - accepted,
        "otherFalseAccepts": false_accepts, "incomplete": errors,
        "firstVerificationMs": rows[0]["ms"], "verificationP95Ms": latency,
        "meetsOfflineTargets": latency is not None and accepted >= 28 and not false_accepts and latency <= 100,
    }


def compare(clips, receivers, consented=False):
    """Only the short-lived enrollment and development stages may retain vectors or similarities in RAM."""
    clips = iter(clips)
    seen = set()
    names = list(receivers)
    reports = {name: {"modelSha256": SPEAKER_SHA256[name], "loadMs": receiver.load_ms, "rows": []}
               for name, receiver in receivers.items()}
    enroll = {name: [] for name in names}
    refs = {}
    calibration = {name: {"devSelf": [], "devOther": []} for name in names}
    input_error = None
    for index, (group, clip_id) in enumerate(layout(consented)):
        if index == 15:
            for name in names:
                ref = centroid(enroll[name])
                dev = calibration[name]
                limits = calibrate([cosine(ref, v) for v in dev["devSelf"]],
                                   [cosine(ref, v) for v in dev["devOther"]], pairwise_minimum(dev["devSelf"]))
                if pairwise_minimum(enroll[name]) <= limits["reject"]:
                    raise ValueError("Inconsistent enrollment speaker")
                refs[name] = ref
                reports[name]["thresholds"] = limits
            enroll.clear()
            calibration.clear()
            del dev
        data = next(clips, None)
        if data:
            if len(data) % 4 or len(data) > 90 * RATE * 4:
                raise ValueError("Invalid PCM length")
            if group == "enroll" and not 3 * RATE * 4 <= len(data) <= 5 * RATE * 4:
                raise ValueError("Expected 3–5 seconds for enrollment")
            digest = hashlib.sha256(data).digest()
            if digest in seen:
                raise ValueError("Duplicate audio across trial clips")
            seen.add(digest)
        elif index < 15:
            raise ValueError("Missing development data")
        else:
            input_error = "missing" if data is None else "undetected"
        # Alternate which resident model runs first, always on identical input bytes.
        for name in (names if index % 2 == 0 else reversed(names)):
            report = reports[name]
            result, elapsed = (measure(receivers[name], data, refs.get(name), report.get("thresholds"))
                               if data else (input_error, None))
            if index < 15 and isinstance(result, str):
                raise ValueError("Enrollment or calibration failed")
            if group == "enroll":
                report.setdefault("firstEmbeddingMs", elapsed)
                enroll[name].append(result)
            elif group in ("devSelf", "devOther"):
                calibration[name][group].append(result)
            else:
                report["rows"].append({"id": clip_id, "group": group, "decision": result, "ms": elapsed})
        del data
    if next(clips, None) is not None:
        raise ValueError("Unexpected additional clips")
    for report in reports.values():
        report.update(summarize(report["rows"], ROOM if consented else GROUPS))
        report["missedSelfIds"] = [row["id"] for row in report["rows"]
                                   if row["group"] in ("zh", "en", "mixed") and row["decision"] != "self"]
        report["falseAcceptIds"] = [row["id"] for row in report["rows"]
                                    if row["group"].startswith("other") and row["decision"] == "self"]
    return reports


def main():
    import contextlib
    import resource
    import stat

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", type=Path, default=Path(os.getenv("MOMO_VOICE_MODELS", Path.home() / ".cache/momo-voice")))
    parser.add_argument("--consented-pipe", action="store_true", help="read consented, independent PCM samples from stdin")
    parser.add_argument("--confirm-consent-and-independence", action="store_true")
    parser.add_argument("--summary", action="store_true", help="omit per-clip decisions and timings")
    args = parser.parse_args()
    if args.consented_pipe != args.confirm_consent_and_independence:
        parser.error("Both consent flags are required for a participant batch")
    if args.consented_pipe and not stat.S_ISFIFO(os.fstat(sys.stdin.fileno()).st_mode):
        parser.error("Participant batches require a pipe, never a recording on disk")
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    try:
        import numpy
        import sherpa_onnx

        with contextlib.ExitStack() as stack:
            receivers = {}
            for name in SPEAKER_MODEL:
                receivers[name] = Receiver(args.models, name)
                stack.callback(receivers[name].close)
            clips = consented_clips(sys.stdin.buffer) if args.consented_pipe else synthetic_clips()
            models = compare(clips, receivers, args.consented_pipe)
    except (EOFError, ImportError, OSError, RuntimeError, ValueError, struct.error, subprocess.SubprocessError):
        parser.error("Cannot compare this batch. Check models, environment, calibration and independent inputs.")
    if args.summary:
        for report in models.values():
            del report["rows"]
    print(json.dumps({
        "source": "consented-pipe" if args.consented_pipe else "synthetic-macos-v2",
        "python": platform.python_version(), "sherpaOnnx": sherpa_onnx.__version__, "numpy": numpy.__version__,
        "cpu": platform.machine(), "threadsPerModel": 2, "timeoutMs": TIMEOUT_MS,
        "enrollmentClips": 3, "developmentClips": 12, "evaluationClips": 90 if args.consented_pipe else 60,
        "browserStopToSendMs": None, "models": models,
    }, ensure_ascii=False, allow_nan=False, indent=2))
    return 0 if all(report["meetsOfflineTargets"] for report in models.values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
