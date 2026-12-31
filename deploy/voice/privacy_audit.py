"""Re-runnable privacy audit for local speech synthesis. Prints counts only.

Starts throw-away receivers on a spare loopback port (never 4876), each under macOS
`sandbox-exec` with outbound network limited to loopback and file writes limited to a private
temporary directory. Sends canary reply texts for normal, client-cancel and failing requests,
then looks for the canary in process output, the sandbox temporary directory, the file system,
the unified log and outbound connections. No text, audio or log line is stored or printed.

    ~/.venvs/momo-voice/bin/python -B deploy/voice/privacy_audit.py run [--port 4879] [--no-real]
    python3 -B deploy/voice/privacy_audit.py run --no-real      # failing-model stub only

Limits: no endpoint monitor, no packet capture, Apple OS telemetry is out of scope, and the
file scan covers the listed roots only.
"""

import argparse
import contextlib
import json
import os
import re
import secrets
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import types
from datetime import datetime
from http.client import HTTPConnection
from pathlib import Path

import privacy

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
SANDBOX = "/usr/bin/sandbox-exec"
LOG = "/usr/bin/log"
LOOPBACK = {"127.0.0.1", "[::1]", "localhost"}
AUDIO_EXT = {".wav", ".pcm", ".raw", ".mp3", ".flac", ".ogg", ".opus", ".m4a", ".aac", ".aif", ".aiff", ".caf", ".webm"}
AUDIO_MAGIC = (b"RIFF", b"ID3", b"fLaC", b"OggS", b"FORM", b"caff")
SKIP_DIRS = {".git", "node_modules", ".nx"}
READ_LIMIT = 16 * 2**20
HEADERS = {"X-Momo": "local-voice", "Content-Type": "application/json"}


def canary(token):
    text = f"窗台上的小猫{token}正在晒太阳。"
    needles = [token.encode(), token.encode("utf-16-le"), text.encode(), json.dumps(text).encode()]
    return text, needles


def profile(tmp):
    """Deny all non-loopback network and every file write outside `tmp`. Later rules win."""
    tmp = os.path.realpath(tmp)
    return "\n".join([
        "(version 1)",
        "(allow default)",
        "(deny network*)",
        '(allow network-outbound (remote ip "localhost:*"))',
        '(allow network-bind (local ip "localhost:*"))',
        '(allow network-inbound (local ip "localhost:*"))',
        "(deny file-write*)",
        f'(allow file-write* (subpath "{tmp}") (literal "/dev/null") (literal "/dev/dtracehelper"))',
        "",
    ])


# ---------------------------------------------------------------- scanners

def count_hits(data, needles):
    return sum(data.count(needle) for needle in needles)


def is_audio(path, head):
    return (os.path.splitext(path)[1].lower() in AUDIO_EXT or head.startswith(AUDIO_MAGIC)
            or head[4:8] == b"ftyp")


def scan_tree(root, since, needles, everything=False):
    """Count regular files modified at or after `since` (all files when `everything`)."""
    counts = {"files": 0, "audio": 0, "canary": 0, "unreadable": 0}
    for base, dirs, names in os.walk(root, followlinks=False):
        dirs[:] = [name for name in dirs if name not in SKIP_DIRS]
        for name in names:
            path = os.path.join(base, name)
            try:
                info = os.lstat(path)
                if not os.path.isfile(path) or os.path.islink(path):
                    continue
                if not everything and info.st_mtime < since and getattr(info, "st_birthtime", 0) < since:
                    continue
                with open(path, "rb") as source:
                    data = source.read(READ_LIMIT)
            except OSError:
                counts["unreadable"] += 1
                continue
            counts["files"] += 1
            counts["audio"] += is_audio(path, data[:16])
            counts["canary"] += bool(count_hits(data, needles))
    return counts


def parse_lsof(output):
    """Parse `lsof -F ftan` into network endpoints and write-open regular files."""
    sockets, writes = set(), set()
    record = {}

    def flush():
        kind, name, access = record.get("t"), record.get("n", ""), record.get("a", "")
        if kind in ("IPv4", "IPv6"):
            sockets.add(name)
        elif kind == "REG" and access in ("w", "u") and not name.startswith("/dev/"):
            writes.add(name)

    for line in output.splitlines():
        if not line:
            continue
        if line[0] == "f":
            flush()
            record = {}
        record[line[0]] = line[1:]
    flush()
    return sockets, writes


def endpoint_hosts(name):
    """'127.0.0.1:4879->127.0.0.1:50321' -> ['127.0.0.1', '127.0.0.1']; '*:80' -> ['*']."""
    hosts = []
    for side in name.split(" ")[0].split("->"):
        host = side.rsplit(":", 1)[0]
        hosts.append(host)
    return hosts


class Sampler(threading.Thread):
    """Poll lsof for the sandboxed process. Keep only counts and the loopback verdict."""

    def __init__(self, pid, period=0.1):
        super().__init__(daemon=True)
        self.pid, self.period = pid, period
        self.halt = threading.Event()
        self.samples = 0
        self.sockets = set()
        self.writes = set()

    def run(self):
        while not self.halt.is_set():
            result = subprocess.run(["lsof", "-nP", "-p", str(self.pid), "-F", "ftan"],
                                    capture_output=True, text=True, timeout=30, check=False)
            sockets, writes = parse_lsof(result.stdout)
            self.samples += 1
            self.sockets |= sockets
            self.writes |= writes
            self.halt.wait(self.period)

    def finish(self):
        self.halt.set()
        self.join()
        outside = {name for name in self.sockets
                   if any(host not in LOOPBACK and host != "*" for host in endpoint_hosts(name))}
        wildcard = {name for name in self.sockets if endpoint_hosts(name)[0] == "*"}
        return {
            "samples": self.samples,
            "sockets": len(self.sockets),
            "nonLoopback": len(outside),
            "wildcardBind": len(wildcard),
            "writeOpenFiles": len(self.writes),
            "writeOpenAudio": sum(os.path.splitext(name)[1].lower() in AUDIO_EXT for name in self.writes),
        }


DENY = re.compile(r"\) deny\(\d+\) ([a-z0-9*-]+)")
DUPLICATE = re.compile(r"(\d+) duplicate reports for")


def parse_denials(lines):
    ops = {}
    for line in lines:
        match = DENY.search(line)
        if not match:
            continue
        extra = DUPLICATE.search(line)
        # http.server resolves the bind address through the local resolver daemon at start-up.
        # That is a local socket, not a remote connection. Keep it apart from real outbound denials.
        # The Metal runtime also tries to update its shader-library index in the user cache.
        key = match.group(1) + (".resolver" if "mDNSResponder" in line else
                                ".metal-cache" if "/com.apple.metal/" in line else "")
        ops[key] = ops.get(key, 0) + (int(extra.group(1)) if extra else 1)
    return ops


def log_lines(start, predicate=None):
    command = [LOG, "show", "--start", start, "--info", "--debug"]
    if predicate:
        command += ["--predicate", predicate]
    return subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                            text=True, errors="replace")


def scan_log(start, needles_text, predicate=None):
    """Stream `log show`. Returns entry count and hits per needle. Nothing is kept."""
    process = log_lines(start, predicate)
    entries, hits = 0, {key: 0 for key in needles_text}
    for line in process.stdout:
        entries += 1
        for key, needle in needles_text.items():
            if needle in line:
                hits[key] += 1
    process.wait()
    return {"entries": entries, **{f"hits_{key}": value for key, value in hits.items()}}


def denials(start, pid):
    predicate = f'eventMessage CONTAINS "({pid}) deny"'
    process = log_lines(start, predicate)
    ops = parse_denials(process.stdout)
    process.wait()
    return ops


# ---------------------------------------------------------------- requests

def raw(port, payload, headers=HEADERS, read=True):
    """Send one request, return (status, cache-control is no-store). Optionally abort early."""
    client = HTTPConnection("127.0.0.1", port, timeout=90)
    try:
        client.request("POST", "/synthesize", payload, headers)
        if not read:
            return None, None
        with client.getresponse() as response:
            try:
                response.read()
            except Exception:
                pass
            return response.status, response.getheader("Cache-Control") == "no-store"
    finally:
        client.close()


def failures(port, text, model="1.7b"):
    """Requests the receiver must reject or abandon. Statuses only."""
    body = {"model": model, "tone": "warm", "text": text}
    cases = {
        "badTone": json.dumps({**body, "tone": "other"}),
        "extraField": json.dumps({**body, "history": [text]}),
        "oversize": json.dumps({**body, "text": text * 400}),
        "malformedJson": '{"text": "' + text + '"',
    }
    statuses, store = {}, 0
    for name, payload in cases.items():
        status, no_store = raw(port, payload.encode())
        statuses[name] = status
        store += bool(no_store)
    # Abort before the response is read: the client closes right after sending.
    raw(port, json.dumps(body).encode(), read=False)
    return {"statuses": statuses, "noStore": store}


def wait_ready(port, process, timeout):
    end = time.time() + timeout
    while time.time() < end:
        if process.poll() is not None:
            raise RuntimeError("receiver exited before it was ready")
        try:
            client = HTTPConnection("127.0.0.1", port, timeout=2)
            client.request("GET", "/health/ready", headers={"X-Momo": "local-voice"})
            if client.getresponse().status == 200:
                return
        except OSError:
            time.sleep(0.25)
        finally:
            client.close()
    raise RuntimeError("receiver not ready in time")


class Window:
    """Count needle hits across chunk boundaries without double-counting. Keeps only a short tail."""

    def __init__(self, needles):
        self.needles = needles
        self.keep = max((len(needle) for needle in needles), default=1) - 1
        self.tail = b""

    def feed(self, chunk):
        data = self.tail + chunk
        # A match lying wholly inside the old tail was counted when it arrived.
        hits = count_hits(data, self.needles) - count_hits(self.tail, self.needles)
        self.tail = data[-self.keep:] if self.keep else b""
        return hits


class Capture:
    """Count output bytes per phase and scan for the canary. Keeps no content."""

    def __init__(self, needles):
        self.needles = needles
        self.phase = "load"
        self.bytes = {}
        self.hits = 0
        self.threads = []
        self.lock = threading.Lock()

    def attach(self, stream):
        window = Window(self.needles)

        def pump():
            for chunk in iter(lambda: stream.read1(4096), b""):
                found = window.feed(chunk)
                with self.lock:
                    self.bytes[self.phase] = self.bytes.get(self.phase, 0) + len(chunk)
                    self.hits += found

        thread = threading.Thread(target=pump, daemon=True)
        thread.start()
        self.threads.append(thread)

    def done(self):
        for thread in self.threads:
            thread.join(10)
        return {"loadBytes": self.bytes.get("load", 0), "serveBytes": self.bytes.get("serve", 0),
                "shutdownBytes": self.bytes.get("shutdown", 0), "canary": self.hits}


def write_profile(tmp):
    """Keep the profile beside, not inside, the writable directory so the file count stays honest."""
    path = tmp.rstrip("/") + ".sb"
    Path(path).write_text(profile(tmp))
    return path


def child_command(sandbox, tmp, argv):
    if not sandbox:
        return argv
    return [SANDBOX, "-f", write_profile(tmp), *argv]


def run_instance(name, argv, port, sandbox, needles, text, drive, ready_timeout=420):
    """Start one receiver, drive requests, stop it, return counts for this instance."""
    tmp = tempfile.mkdtemp(prefix="momo-privacy-audit-")
    try:
        return _run_instance(name, argv, port, sandbox, needles, text, drive, ready_timeout, tmp)
    except BaseException:
        subprocess.run(["rm", "-rf", tmp, tmp + ".sb"], check=False)
        raise


def _run_instance(name, argv, port, sandbox, needles, text, drive, ready_timeout, tmp):
    result = {"name": name, "sandbox": bool(sandbox)}
    env = {**os.environ, "TMPDIR": tmp, "PYTHONUNBUFFERED": "1", "PYTHONDONTWRITEBYTECODE": "1"}
    capture = Capture(needles)
    started = datetime.now()
    process = subprocess.Popen(child_command(sandbox, tmp, argv), stdout=subprocess.PIPE,
                               stderr=subprocess.PIPE, env=env, cwd=tmp,
                               # A backgrounded parent hands down SIG_IGN. The receiver stops on SIGINT.
                               preexec_fn=lambda: signal.signal(signal.SIGINT, signal.SIG_DFL))
    sampler = None
    try:
        capture.attach(process.stdout)
        capture.attach(process.stderr)
        wait_ready(port, process, ready_timeout)
        capture.phase = "serve"
        sampler = Sampler(process.pid)
        sampler.start()
        result["requests"] = drive(port, text)
        wait_ready(port, process, 300)  # Serial receiver: ready again means the queue drained.
    finally:
        if sampler:
            result["connections"] = sampler.finish()
        capture.phase = "shutdown"
        if process.poll() is None:
            process.send_signal(signal.SIGINT)
            try:
                process.wait(30)
            except subprocess.TimeoutExpired:
                process.terminate()
                with contextlib.suppress(subprocess.TimeoutExpired):
                    process.wait(10)
                if process.poll() is None:
                    process.kill()
        result["exitCode"] = process.returncode
        result["output"] = capture.done()
        process.stdout.close()
        process.stderr.close()
        result["pid"] = process.pid
        result["start"] = started.strftime("%Y-%m-%d %H:%M:%S")
    result["tmp"] = scan_tree(tmp, 0, needles, everything=True)
    return result, tmp


def real_drive(port, text):
    counts = privacy.probe(port, text)
    return {"probe": counts, "failures": failures(port, text)}


def stub_drive(port, text):
    counts = {"ok": 0, "failBeforeAudio": 0, "failMidStream": 0, "cancelled": 0, "noStore": 0}
    for mode in ("OK", "FAILFIRST", "FAILMID", "CANCEL"):
        payload = json.dumps({"model": "1.7b", "tone": "warm", "text": f"{mode}-{text}"})
        client = HTTPConnection("127.0.0.1", port, timeout=30)
        try:
            client.request("POST", "/synthesize", payload, HEADERS)
            response = client.getresponse()
            counts["noStore"] += response.getheader("Cache-Control") == "no-store"
            if mode == "CANCEL":
                response.read(48)
                counts["cancelled"] += 1
                continue
            try:
                response.read()
                counts["ok" if response.status == 200 else "failBeforeAudio"] += 1
            except Exception:
                counts["failMidStream"] += 1
        finally:
            client.close()
    return {"stub": counts, "failures": failures(port, text)}


def stub_server(port):
    """Real Handler and main() with a model that fails and echoes the reply text in its error."""
    import server

    class Failing:
        asr = speaker = speaker_model = moods = None
        tts = object()
        speech = "1.7b"

        def __init__(self, *args):
            pass

        def synthesize(self, text, tone, speaker="Serena"):
            if text.startswith("FAILFIRST"):
                raise RuntimeError(text)
            yield 24_000, bytes(4096)
            if text.startswith("FAILMID"):
                raise RuntimeError(text)
            if text.startswith("CANCEL"):
                for _ in range(2000):
                    yield 24_000, bytes(4096)
                    time.sleep(0.005)
            yield 24_000, bytes(4096)

    # server.main() reads MLX peak memory on shutdown. Keep the stub runnable without MLX.
    mlx = types.ModuleType("mlx")
    core = types.ModuleType("mlx.core")
    core.get_peak_memory = lambda: 0
    mlx.core = core
    sys.modules.update({"mlx": mlx, "mlx.core": core})
    server.Models = Failing
    sys.argv = ["server.py", "--speech", "1.7b", "--port", str(port)]
    server.main()


def free_port():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def sandbox_control(python, port):
    """Prove the profile blocks what it claims to: outside write, outside network, loopback ok."""
    tmp = tempfile.mkdtemp(prefix="momo-privacy-audit-")
    sb = write_profile(tmp)
    code = (
        "import socket,sys\n"
        "r=[]\n"
        "try: open(sys.argv[1],'w'); r.append(0)\n"
        "except OSError: r.append(1)\n"
        "s=socket.socket(); s.settimeout(3)\n"
        "try: s.connect(('192.0.2.1',9)); r.append(0)\n"
        "except OSError as e: r.append(int(e.errno==1))\n"
        "l=socket.socket(); l.bind(('127.0.0.1',int(sys.argv[2]))); l.listen()\n"
        "c=socket.create_connection(('127.0.0.1',int(sys.argv[2]))); r.append(1)\n"
        "print(*r)\n"
    )
    target = os.path.join(os.path.expanduser("~"), f".momo-privacy-audit-{secrets.token_hex(4)}")
    out = subprocess.run([SANDBOX, "-f", sb, python, "-B", "-c", code, target, str(port)],
                         capture_output=True, text=True, timeout=30, check=False)
    leaked = os.path.exists(target)
    if leaked:
        os.unlink(target)
    subprocess.run(["rm", "-rf", tmp, sb], check=False)
    values = out.stdout.split()
    return {"outsideWriteBlocked": int(values[0]) if len(values) == 3 else 0,
            "outsideNetworkBlocked": int(values[1]) if len(values) == 3 else 0,
            "loopbackWorks": int(values[2]) if len(values) == 3 else 0,
            "outsideFileExists": int(leaked)}


def roots():
    found = {"modelCache": Path.home() / ".cache/momo-voice", "tmp": Path("/tmp"),
             "TMPDIR": Path(tempfile.gettempdir()), "repo": REPO}
    return {key: os.path.realpath(path) for key, path in found.items()}


def audit(options):
    token = secrets.token_hex(5) + "z"
    control = "ctl" + secrets.token_hex(5)
    text, needles = canary(token)
    python = options.python
    since = time.time() - 1
    start = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    sandbox = not options.no_sandbox and os.path.exists(SANDBOX)
    report = {"startedAt": start, "tool": "privacy_audit.py", "sandbox": sandbox,
              "python": subprocess.run([python, "-V"], capture_output=True, text=True).stdout.strip()}
    if sandbox:
        report["sandboxControl"] = sandbox_control(python, free_port())
    instances, tmps = [], []
    plans = []
    if not options.no_real:
        plans.append(("mlx-1.7b", [python, "-B", str(HERE / "server.py"), "--speech", "1.7b",
                                   "--port", str(options.port)], options.port, real_drive))
    stub_port = free_port()
    plans.append(("stub-failing-model", [python, "-B", str(HERE / "privacy_audit.py"), "stub-server",
                                         "--port", str(stub_port)], stub_port, stub_drive))
    try:
        for name, argv, port, drive in plans:
            if port == 4876:
                raise SystemExit("Refusing to use the production receiver port")
            result, tmp = run_instance(name, argv, port, sandbox, needles, text, drive)
            instances.append(result)
            tmps.append(tmp)
        time.sleep(4)  # Let the unified log flush.
        subprocess.run(["/usr/bin/logger", "-t", "momo-privacy-audit", control], check=False)
        time.sleep(3)
        for result in instances:
            result["denials"] = denials(start, result["pid"]) if sandbox else None
            result["processLog"] = scan_log(start, {"canary": token}, f"processID == {result['pid']}")
        report["systemLog"] = scan_log(start, {"canary": token, "control": control})
        report["fileScan"] = {key: scan_tree(path, since, needles) for key, path in roots().items()}
    finally:
        for tmp in tmps:
            subprocess.run(["rm", "-rf", tmp, tmp + ".sb"], check=False)
    report["instances"] = instances
    report["verdict"] = verdict(report)
    return report


def verdict(report):
    problems = []
    if report["sandbox"]:
        control = report["sandboxControl"]
        if not (control["outsideWriteBlocked"] and control["outsideNetworkBlocked"] and control["loopbackWorks"]
                and not control["outsideFileExists"]):
            problems.append("sandbox control failed")
    for item in report["instances"]:
        name = item["name"]
        if item["output"]["canary"] or item["output"]["serveBytes"]:
            problems.append(f"{name}: output")
        if item["tmp"]["canary"] or item["tmp"]["audio"]:
            problems.append(f"{name}: temporary files")
        connections = item.get("connections") or {}
        # The receiver's own listening socket must be visible, otherwise the sampler saw nothing.
        if connections.get("samples", 0) < 1 or connections.get("sockets", 0) < 1:
            problems.append(f"{name}: connection sampler saw nothing")
        if connections.get("nonLoopback") or connections.get("wildcardBind"):
            problems.append(f"{name}: connections")
        if connections.get("writeOpenAudio"):
            problems.append(f"{name}: audio handle")
        if item["processLog"]["hits_canary"]:
            problems.append(f"{name}: process log")
        if item["denials"] and any(op.startswith("network") and not op.endswith(".resolver") for op in item["denials"]):
            problems.append(f"{name}: network denials")
        if item["denials"] and any(op.startswith("file-write") and not op.endswith(".metal-cache")
                                   for op in item["denials"]):
            problems.append(f"{name}: unexpected write attempts")
    if report["systemLog"]["hits_canary"]:
        problems.append("system log")
    if report["systemLog"]["hits_control"] < 1:
        problems.append("log scan control not found")
    for key, value in report["fileScan"].items():
        if value["canary"]:
            problems.append(f"files in {key}")
    return {"pass": not problems, "problems": problems}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    run = sub.add_parser("run")
    run.add_argument("--port", type=int, default=4879)
    run.add_argument("--python", default=sys.executable)
    run.add_argument("--no-real", action="store_true", help="skip the MLX receiver")
    run.add_argument("--no-sandbox", action="store_true")
    run.add_argument("--out", type=Path)
    stub = sub.add_parser("stub-server")
    stub.add_argument("--port", type=int, required=True)
    options = parser.parse_args(argv)
    if options.command == "stub-server":
        return stub_server(options.port)
    # Let a terminated audit still stop and clean up the receivers it started.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    report = audit(options)
    text = json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True)
    if options.out:
        options.out.write_text(text + "\n")
    print(text)
    return 0 if report["verdict"]["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
