"""Asks the speech service on this machine. Used as the container's health check, and to see how long recordings waited.

python -B ask.py          exits with 0 when the service is ready
python -B ask.py waits    the latest recordings: how long each waited and was recognised, in milliseconds
"""

import sys
from contextlib import closing
from http.client import HTTPConnection


def ask(path, port=4876):
    with closing(HTTPConnection("127.0.0.1", port, timeout=3)) as connection:
        connection.request("GET", path, headers={"X-Momo": "local-voice"})
        response = connection.getresponse()
        return response.status, response.read().decode()


if __name__ == "__main__":
    waits = sys.argv[1:] == ["waits"]
    try:
        status, body = ask("/waits" if waits else "/health/ready")
    except OSError:
        raise SystemExit("语音服务没有响应。") from None
    if status != 200:
        raise SystemExit(f"语音服务返回 {status}。")
    if waits:
        print(body.replace("}, ", "},\n ") if body != "[]" else "还没有录音。")
