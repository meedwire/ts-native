"""What the measures of this folder ask of the device in ANDROID_SERIAL."""
import os, re, subprocess

PENDING = 2**63 - 1


def parse_sf(raw):
    header, *rows = raw.strip().splitlines()
    period = int(header)
    frames = {}
    for row in rows:
        desired, present, ready = map(int, row.split())
        if 0 < present < PENDING:
            frames[present] = ready
    times = sorted(frames)
    if len(times) < 2:
        raise ValueError("insufficient actual presentations")
    return {"period_ns": period, "first_ns": times[0], "last_ns": times[-1],
            "interval_ms": [(b-a)/1e6 for a, b in zip(times, times[1:])],
            "ready_to_present_ms": [(p-r)/1e6 for p, r in frames.items() if 0 < r <= p]}


def shell(command):
    return subprocess.run(["adb", "-s", os.environ["ANDROID_SERIAL"], "shell", command],
                          check=True, timeout=45, stdout=subprocess.PIPE,
                          text=True, errors="replace").stdout


def cpu_snapshot(pid, path):
    # Android toybox TIME+ is cumulative thread CPU in minutes:seconds.hundredths.
    raw = shell(f"ps -T -p {pid} -o PID,TID,TIME+,NAME 2>&1 || true")
    path.write_text(raw)
    result = {}
    for line in raw.splitlines():
        match = re.fullmatch(r"\s*(\d+)\s+(\d+)\s+(\d+):(\d+)\.(\d+)\s+(.+)", line)
        if match and match[1] == pid:
            result[match[2]] = (match[6], round((int(match[3])*60 + float(match[4]+"."+match[5]))*1000))
    return result
