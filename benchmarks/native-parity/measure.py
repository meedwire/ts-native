#!/usr/bin/env python3
"""Cold and warm flings on compose, views and ts, in alternating order. ANDROID_SERIAL required."""
import argparse, json, os, re, shlex, statistics, sys, time
from pathlib import Path

import lab

APPS = {
    "compose": "dev.nativets.parity.compose/parity.MainActivity",
    "views": "dev.nativets.parity.views/parity.MainActivity",
    "ts": "dev.nativets.parity.ts/dev.nativets.ui.MainActivity",
}
# cold: rows never shown. back: the same rows again. Same coordinates and timing for every app.
PHASES = [("cold", "down", 10), ("back", "up", 10)]


def layer(app):
    # Android 16 lists a container (hex prefix) and the buffer layer under the same name. All of them draw in the window itself.
    name = re.escape(APPS[app])
    pattern = rf"{name}#\d+"
    names = [re.sub(r"^RequestedLayerState\{", "", line.strip()).split(" parentId=")[0]
             for line in lab.shell("dumpsys SurfaceFlinger --list").splitlines()]
    matches = [n for n in names if re.fullmatch(pattern, n)]
    if len(matches) != 1:
        raise ValueError(f"{app}: expected one buffer layer, got {matches} in {[n for n in names if 'parity' in n]}")
    return matches[0]


def quantile(values, q):
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, max(0, -(-len(ordered) * q // 1).__int__() - 1))]


def summarize(windows):
    gaps = [g for w in windows for g in w["interval_ms"]]
    period = statistics.median(w["period_ns"] for w in windows) / 1e6
    return {"frames": len(gaps), "period_ms": round(period, 2), "p50": round(quantile(gaps, .5), 2),
            "p95": round(quantile(gaps, .95), 2), "p99": round(quantile(gaps, .99), 2), "max": round(max(gaps), 2),
            "missed_pct": round(100 * sum(g > 1.5 * period for g in gaps) / len(gaps), 2),
            "over33": sum(g > 33.4 for g in gaps)}


def run(app, folder):
    package = APPS[app].split("/")[0]
    lab.shell("am force-stop " + package)
    folder.mkdir(parents=True)
    try:
        (folder / "start").write_text(lab.shell("am start -W -n " + APPS[app]))
        time.sleep(4)
        pid = lab.shell("pidof " + package).strip()
        name = shlex.quote(layer(app))
        width, height = map(int, re.findall(r"(\d+)x(\d+)", lab.shell("wm size"))[-1])
        result = {"app": app, "thermal": lab.shell("dumpsys thermalservice | grep -m1 'Thermal Status'").strip()}
        for phase, way, count in PHASES:
            before = lab.cpu_snapshot(pid, folder / (phase + ".cpu0"))
            windows = []
            for i in range(count):
                a, b = (height * 78 // 100, height * 30 // 100) if way == "down" else (height * 30 // 100, height * 78 // 100)
                # From rest: a finger that comes down on a page still moving stops it, and a page that then draws nothing new (until the
                # finger moves) would count as a missed frame against one that draws the same again.
                raw = lab.shell(f"sleep 2; dumpsys SurfaceFlinger --latency-clear {name} >/dev/null; "
                                f"input swipe {width//2} {a} {width//2} {b} 120; sleep 0.6; "
                                f"dumpsys SurfaceFlinger --latency {name}")
                (folder / f"{phase}{i}.sf").write_text(raw)
                windows.append(lab.parse_sf(raw))
            after = lab.cpu_snapshot(pid, folder / (phase + ".cpu1"))
            result[phase] = summarize(windows)
            result[phase]["cpu_ms"] = sum(v[1] - before.get(t, (0, 0))[1] for t, v in after.items())
            if app not in ("compose", "views"):
                (folder / (phase + ".log")).write_text(lab.shell(f"logcat -d --pid={pid} -s ntui_web_host:I NTUI:I"))
            (folder / (phase + ".png")).write_bytes(__import__("subprocess").run(
                ["adb", "-s", os.environ["ANDROID_SERIAL"], "exec-out", "screencap", "-p"], stdout=-1, check=True).stdout)
        if lab.shell("pidof " + package).strip() != pid:
            raise ValueError("app restarted")
        memory = lab.shell("dumpsys meminfo " + package)
        result["pss_kb"] = int(re.search(r"TOTAL PSS:\s+(\d+)", memory)[1])
        return result
    finally:
        lab.shell("am force-stop " + package)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--apps", default="compose,views,ts")
    args = parser.parse_args()
    args.out.mkdir(parents=True)
    apps, results = args.apps.split(","), []
    for r in range(args.rounds):
        for app in apps[r % len(apps):] + apps[:r % len(apps)]:
            results.append({"round": r, **run(app, args.out / f"{r}-{app}")})
            print(json.dumps(results[-1]), flush=True)
            (args.out / "summary.json").write_text(json.dumps(results, indent=1))
            time.sleep(5)


if __name__ == "__main__":
    main()
