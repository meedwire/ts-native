// Offline diagnostic only. Never use host contention to waive a missed frame.
import { readFileSync } from "node:fs";

interface Bounds { min: bigint; max: bigint }
interface HostSample { at: bigint; until?: bigint; counters: bigint[] }
interface RenderSpan { cpu: number; start: bigint; end: bigint }
interface GuestWindow { start: bigint; end: bigint; busy: bigint[]; render?: RenderSpan[] }

function limits(values: bigint[]): Bounds {
  const first = values[0];
  if (first === undefined) throw Error("Missing clock observations");
  let min = first;
  let max = first;
  for (const x of values) {
    if (x < min) min = x;
    if (x > max) max = x;
  }
  return { min, max };
}

// Each round trip encloses the guest's reading. Intersect within a burst,
// then take the envelope across bursts to allow for drift during the trace.
function probeBounds(rows: bigint[][]): Bounds {
  const lower: bigint[] = [];
  const upper: bigint[] = [];
  for (const row of rows) {
    const [send, guest, receive] = row;
    if (row.length !== 3 || send === undefined || guest === undefined || receive === undefined ||
        send > receive) throw Error("Invalid clock probe");
    lower.push(send - guest);
    upper.push(receive - guest);
  }
  const min = limits(lower).max;
  const max = limits(upper).min;
  if (min > max) throw Error("Clock probes disagree");
  return { min, max };
}

export function clockBounds(realtimeOffsets: bigint[], before: bigint[][], after: bigint[][]): Bounds {
  const a = probeBounds(before);
  const b = probeBounds(after);
  const guest = limits(realtimeOffsets);
  return {
    min: guest.min + (a.min < b.min ? a.min : b.min),
    max: guest.max + (a.max > b.max ? a.max : b.max),
  };
}

function numbers(text: string): bigint[][] {
  return text.trim().split(/\r?\n/).map(line => line.trim().split(/\s+/).map(x => {
    if (!/^\d+$/.test(x)) throw Error("Expected unsigned nanoseconds or integer identifiers");
    return BigInt(x);
  }));
}

export function parseHostSamples(text: string): HostSample[] {
  const [ids, ...rows] = numbers(text);
  if (!ids || new Set(ids).size !== ids.length || ids.includes(0n) || rows.length < 2)
    throw Error("Missing or duplicate vCPU thread IDs or samples");
  let epoch: bigint | undefined;
  return rows.map(row => {
    const [begin, at] = row;
    const end = row.at(-1);
    if (row.length !== 3 + ids.length * 2 || begin === undefined || at === undefined ||
        end === undefined || end < begin) throw Error("Invalid host snapshot");
    const offset = at - begin;
    if (epoch === undefined) epoch = offset;
    if (offset - epoch > 2_000_000n || epoch - offset > 2_000_000n) throw Error("Host clock changed");
    const counters = row.slice(2, -1).filter((_, i) => i % 2 === 0);
    return { at, until: at + (end - begin), counters };
  });
}

// Guest CPU numbers do not identify host threads. Bound each running
// slice by the largest host delta that could cover it, even if this picks
// different threads for successive slices. Waiting time contributes zero.
function renderBounds(guest: GuestWindow, samples: HostSample[], offset: Bounds) {
  if (guest.render === undefined) return undefined;
  const running = guest.busy.map(() => 0n);
  let renderScheduled = 0n;
  let renderDeficit = 0n;
  let previousEnd = guest.start;
  let left = 0;
  let right = 0;
  for (const span of guest.render) {
    const length = span.end - span.start;
    const prior = running[span.cpu];
    const busy = guest.busy[span.cpu];
    if (span.start < previousEnd || span.end > guest.end || length <= 0n ||
        prior === undefined || busy === undefined || prior + length > busy)
      throw Error("Invalid render scheduler span");
    previousEnd = span.end;
    running[span.cpu] = prior + length;
    while (left + 1 < samples.length) {
      const next = samples[left + 1];
      if (!next || (next.until ?? next.at) > span.start + offset.min) break;
      left++;
    }
    while (right < samples.length) {
      const next = samples[right];
      if (!next || next.at >= span.end + offset.max) break;
      right++;
    }
    const a = samples[left];
    const b = samples[right];
    if (!a || !b || (a.until ?? a.at) > span.start + offset.min) throw Error("Missing render bounds");
    let largest = 0n;
    for (const [i, value] of b.counters.entries()) {
      const base = a.counters[i];
      if (base === undefined) throw Error("Missing vCPU counter");
      if (value - base > largest) largest = value - base;
    }
    renderScheduled += length;
    if (length > largest) renderDeficit += length - largest;
  }
  return { renderScheduled, renderDeficit };
}

export function compareEmulatorCpu(guest: GuestWindow, samples: HostSample[], offset: Bounds) {
  const { start, end, busy } = guest;
  if (end <= start || offset.min > offset.max || !busy.length ||
      busy.some(t => t < 0n || t > end - start)) throw Error("Invalid CPU window");
  let left: HostSample | undefined;
  let right: HostSample | undefined;
  let previous: HostSample | undefined;
  for (const sample of samples) {
    const prior = previous;
    if (sample.counters.length !== busy.length || (sample.until ?? sample.at) < sample.at ||
        (prior && (sample.at <= prior.at || sample.at < (prior.until ?? prior.at))) ||
        sample.counters.some((v, i) => v < 0n || (prior && v < (prior.counters[i] ?? v))))
      throw Error("CPU counter count or monotonicity mismatch");
    if ((sample.until ?? sample.at) <= start + offset.min) left = sample;
    if (!right && sample.at >= end + offset.max) right = sample;
    previous = sample;
  }
  if (!left || !right) throw Error("Host samples do not bracket guest window");
  const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);
  const guestBusy = sum(busy);
  const hostCpu = sum(right.counters) - sum(left.counters);
  return { ...renderBounds(guest, samples, offset), guestBusy, hostCpu, deficit: guestBusy > hostCpu ? guestBusy - hostCpu : 0n,
    clockWidth: offset.max - offset.min,
    hostWindow: (right.until ?? right.at) - left.at, guestWindow: end - start };
}

// Include idle slices in the coverage check. A missing CPU or truncated
// scheduler stream must not be interpreted as time spent idle.
function guestWindow(trace: string, start: bigint, end: bigint, tid?: bigint) {
  if (start < 0n || end <= start) throw Error("Invalid trace interval");
  if (tid !== undefined && tid <= 0n) throw Error("Invalid render TID");
  const renderSql = tid === undefined ? "" : `
    UNION ALL SELECT 'thread', count(*), 0, 0 FROM thread WHERE tid=${tid}
    UNION ALL SELECT 'render', cpu, a, b FROM spans JOIN thread USING(utid) WHERE tid=${tid}`;
  const sql = `
    WITH spans AS (
      SELECT cpu, utid, max(ts, ${start}) a, min(ts + dur, ${end}) b
      FROM sched WHERE dur > 0 AND ts < ${end} AND ts + dur > ${start}
    )
    SELECT 'cpu', cpu, sum(b-a), sum(CASE WHEN utid <> 0 THEN b-a ELSE 0 END)
    FROM spans GROUP BY cpu ${renderSql}
    UNION ALL SELECT 'clock', clock_value-ts, 0, 0 FROM clock_snapshot WHERE clock_id=1
    UNION ALL SELECT 'loss', value, 0, 0 FROM stats WHERE severity='data_loss' AND value>0`;
  const exe = process.env.TRACE_PROCESSOR ?? "trace_processor_shell";
  const run = Bun.spawnSync([exe, "--no-agent", "query", trace, sql]);
  if (run.exitCode !== 0) throw Error(run.stderr.toString());
  const busy: bigint[] = [];
  const render: RenderSpan[] | undefined = tid === undefined ? undefined : [];
  let threadFound = false;
  const offsets: bigint[] = [];
  for (const line of run.stdout.toString().trim().split(/\r?\n/).slice(1)) {
    const [kind, value, coverage, ns] = line.replaceAll('"', "").split(",");
    if (!value || !coverage || !ns) throw Error("Incomplete Perfetto row");
    if (kind === "clock") offsets.push(BigInt(value));
    else if (kind === "thread") threadFound = value === "1";
    else if (kind === "render" && render) render.push({ cpu: Number(value), start: BigInt(coverage), end: BigInt(ns) });
    else if (kind === "cpu" && BigInt(coverage) === end - start) busy[Number(value)] = BigInt(ns);
    else throw Error("Trace loss or scheduler coverage gap");
  }
  if (render && !threadFound) throw Error("Missing or ambiguous render TID");
  if (Object.keys(busy).length !== busy.length) throw Error("Missing guest CPU");
  render?.sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
  return { busy, offsets, render };
}

// mksh exposes seconds with six fractional digits. The fallback date command
// returns nanoseconds. Keep the full epoch out of floating-point arithmetic.
export function clockReply(line: string, id: number, sentMs: number, receivedMs: number): bigint[] {
  const match = /^(\d+) (\d{10}\.\d{6}|\d{19})$/.exec(line);
  const stamp = match?.[2];
  if (!stamp || match?.[1] !== String(id) || receivedMs < sentMs) throw Error("Invalid clock reply");
  const micros = stamp.includes(".");
  const guest = micros ? BigInt(stamp.replace(".", "")) * 1000n : BigInt(stamp);
  // Guest microseconds and host milliseconds both truncate.
  return [BigInt(sentMs) * 1_000_000n - (micros ? 999n : 0n), guest, (BigInt(receivedMs) + 1n) * 1_000_000n];
}

async function probeClock(serial: string | undefined) {
  if (!serial || !/^emulator-\d+$/.test(serial)) throw Error("Specify a local emulator serial");
  const command = 'echo READY; while read -r id; do t=$EPOCHREALTIME; ' +
    'if [ -z "$t" ]; then t=$(date +%s%N); fi; echo "$id $t"; done';
  const child = Bun.spawn(["adb", "-s", serial, "shell", "-T", command], {
    stdin: "pipe", stdout: "pipe", stderr: "inherit",
  });
  const timeout = setTimeout(() => child.kill(), 10_000);
  const rows: bigint[][] = [];
  const decoder = new TextDecoder();
  let pending = "";
  let sent: number | undefined;
  const count = 8;
  try {
    for await (const chunk of child.stdout) {
      const received = Date.now();
      pending += decoder.decode(chunk, { stream: true });
      if (!pending.endsWith("\n")) continue;
      const line = pending.replace(/\r?\n$/, "");
      pending = "";
      if (sent === undefined) {
        if (line !== "READY") throw Error("Unexpected emulator handshake");
      } else {
        rows.push(clockReply(line, rows.length, sent, received));
      }
      if (rows.length === count) {
        await child.stdin.end();
      } else {
        sent = Date.now();
        child.stdin.write(rows.length + "\n");
        await child.stdin.flush();
      }
    }
    if (await child.exited !== 0 || rows.length !== count || pending) throw Error("Incomplete clock burst");
    probeBounds(rows);
    for (const row of rows) console.log(row.join(" "));
  } finally {
    clearTimeout(timeout);
    if (child.exitCode === null) child.kill();
  }
}

if (import.meta.main && process.argv[2] === "--probe") {
  await probeClock(process.argv[3]);
} else if (import.meta.main) {
  const [trace, prefix, from, to, tid] = process.argv.slice(2);
  if (!trace || !prefix || !from || !to)
    throw Error("Usage: android-emulator-cpu.ts TRACE PREFIX START_NS END_NS [RENDER_TID]");
  const start = BigInt(from);
  const end = BigInt(to);
  const { busy, offsets, render } = guestWindow(trace, start, end, tid === undefined ? undefined : BigInt(tid));
  const read = (suffix: string) => readFileSync(prefix + suffix, "utf8");
  const bounds = clockBounds(offsets, numbers(read(".before")), numbers(read(".after")));
  const result = compareEmulatorCpu({ start, end, busy, render }, parseHostSamples(read(".cpu")), bounds);
  console.log(JSON.stringify({ unit: "ns", ...result }, (_, v) => typeof v === "bigint" ? String(v) : v));
}
