"""Score one 305 batch. Only anonymous IDs, timing metadata and binary votes are accepted."""

import argparse
import json
from collections import Counter
from pathlib import Path

TONES = ("warm", "bright", "gentle")
CONFIGS = ("qwen3-tts-1.7b-6bit-320ms-v1", "qwen3-tts-0.6b-8bit-320ms-v1")
STAMP = ("sentAt", "committedAt", "displayedAt", "playableAt")


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def score(batch, left, right):
    for key in ("batch", "build", "device", "chat", "config"):
        require(isinstance(batch[key], str) and batch[key].strip(), "Missing batch metadata")
    require(batch["config"] in CONFIGS, "Unexpected speech configuration")
    for key in ("coldStartMs", "peakMiB", "interruptions"):
        require(type(batch[key]) is int and batch[key] >= int(key != "interruptions"), "Invalid measurement")
    samples = batch["samples"]
    require(len(samples) == 30, "Expected all 30 measurements")
    require(Counter(row["tone"] for row in samples) == {tone: 10 for tone in TONES}, "Expected 10 per tone")
    require({row["language"] for row in samples} == {"zh", "en", "mixed"}, "Missing a language")
    ids = {f"{i:02}" for i in range(1, 31)}
    require({row["id"] for row in samples} == ids, "Missing or duplicate sample ID")
    require(len({row["sentAt"] for row in samples}) == 30, "Reused measurement")
    for review in (left, right):
        require(review["batch"] == batch["batch"], "Mismatched batch")
        require(isinstance(review["reviewer"], str) and review["reviewer"].strip(), "Missing reviewer")
        require(set(review["votes"]) == ids, "Missing votes")
        require(all(type(v) is bool for v in review["votes"].values()), "Votes must be boolean")
    require(left["reviewer"].strip() != right["reviewer"].strip(), "Two independent reviewers required")

    delays, total = [], []
    failed = {tone: [] for tone in TONES}
    disagreements = {tone: [] for tone in TONES}
    for row in samples:
        require(row["config"] == batch["config"], "Mixed configurations")
        times = [row[key] for key in STAMP]
        require(all(type(t) is int and t > 0 for t in times), "Missing timestamp")
        sent, committed, displayed, playable = times
        require(sent <= committed <= displayed < playable, "Text must appear first")
        delays.append(playable - committed)
        total.append(playable - sent)
        key = row["id"]
        a, b = left["votes"][key], right["votes"][key]
        if a != b:
            disagreements[row["tone"]].append(key)
        if not (a and b):
            failed[row["tone"]].append(key)
    # Nearest-rank P95 for exactly 30 observations.
    commit_p95, send_p95 = sorted(delays)[28], sorted(total)[28]
    agreed = 30 - sum(map(len, failed.values()))
    return {
        "commitP95Ms": commit_p95,
        "sendP95Ms": send_p95,
        "accepted": agreed,
        "failed": failed,
        "disagreements": disagreements,
        "pass": commit_p95 <= 3000 and send_p95 <= 8000 and agreed >= 27 and batch["interruptions"] == 0,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("paths", type=Path, nargs=3)
    try:
        summary = score(*(json.loads(p.read_text()) for p in parser.parse_args().paths))
    except (KeyError, TypeError, ValueError, OSError):
        parser.error("Incomplete or inconsistent trial. Check metadata, timestamps and reviewer votes.")
    print(json.dumps(summary, indent=2))
    raise SystemExit(0 if summary["pass"] else 1)
