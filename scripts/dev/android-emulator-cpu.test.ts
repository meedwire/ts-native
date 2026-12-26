import { expect, test } from "bun:test";
import { compareEmulatorCpu, parseHostSamples, clockBounds, clockReply } from "./android-emulator-cpu.ts";

const ms = 1_000_000n;
const busy = [100n, 100n, 100n, 100n].map(x => x * ms);
const sample = (at: bigint, counter: bigint) => ({
  at: at * ms, counters: busy.map(() => counter * ms),
});
const window = { start: 10n * ms, end: 110n * ms, busy };
const exact = { min: 0n, max: 0n };

test("compares cumulative per-thread CPU in ns, without assuming vCPU order", () => {
  const host = [sample(10n, 20n), sample(110n, 100n)];
  expect(compareEmulatorCpu(window, host, exact).deficit).toBe(80n * ms);
});

test("brackets the entire uncertain window, including adjacent samples", () => {
  const host = [sample(9n, 0n), sample(10n, 1n), sample(110n, 81n), sample(111n, 82n)];
  const uncertainty = { min: -ms, max: ms };
  expect(compareEmulatorCpu(window, host, uncertainty).deficit).toBe(72n * ms);
  expect(compareEmulatorCpu(window, host, uncertainty).clockWidth).toBe(2n * ms);
  expect(compareEmulatorCpu(window, [sample(9n, 0n), sample(111n, 101n)], uncertainty).deficit).toBe(0n);
  expect(() => compareEmulatorCpu(window, host.slice(1), uncertainty)).toThrow();
});

test("rejects incomplete samples, reversed counters, missing CPUs and impossible guest budgets", () => {
  const left = sample(10n, 20n);
  const right = sample(110n, 100n);
  const good = [left, right];
  expect(() => compareEmulatorCpu(window, [left, sample(20n, 1n), right], exact)).toThrow();
  expect(() => compareEmulatorCpu({ ...window, busy: busy.slice(1) }, good, exact)).toThrow();
  expect(() => compareEmulatorCpu({ ...window, end: 109n * ms }, good, exact)).toThrow();
  expect(() => parseHostSamples("1 2\n1 2 3 4 5")).toThrow();
  expect(() => parseHostSamples("1 1\n1 2 3 4 5 6 7")).toThrow();
});

test("converts host clock and guest realtime bounds without losing nanoseconds", () => {
  const epoch = 1797382171091174001n;
  const probes = [[epoch - 4n, epoch, epoch + 7n], [epoch - 2n, epoch, epoch + 12n]];
  const bounds = clockBounds([epoch, epoch + 1n], probes, probes);
  expect(bounds).toEqual({ min: epoch - 2n, max: epoch + 8n });
  expect(() => clockBounds([epoch], [], probes)).toThrow();
  expect(() => clockBounds([epoch], [...probes, [1n, 20n, 2n]], probes)).toThrow();
});

test("a snapshot that overlaps the measured interval cannot serve as its left edge", () => {
  const samples = parseHostSamples("7\n0 100 10 3 1\n9 109 15 3 14\n30 130 26 3 31");
  const result = compareEmulatorCpu({ start: 110n, end: 128n, busy: [18n] }, samples, exact);
  expect(result.hostCpu).toBe(16n);
  expect(result.deficit).toBe(2n);
});

test("guest microsecond timestamps widen the lower clock bound without rounding the epoch", () => {
  const row = clockReply("2 1797399628.000097", 2, 20, 21);
  expect(row).toEqual([19_999_001n, 1797399628000097000n, 22_000_000n]);
  expect(clockReply("3 1797399628000097111", 3, 20, 21))
    .toEqual([20_000_000n, 1797399628000097111n, 22_000_000n]);
});

test("rejects stale replies, truncated dates and clock reversal", () => {
  for (const reply of ["1 1797399628.000097", "2 1797399628.123", "2 ", "2 1797399628", "2 0.000000 extra"]) {
    expect(() => clockReply(reply, 2, 20, 21)).toThrow();
  }
  expect(() => clockReply("2 1797399628.000097", 2, 21, 20)).toThrow();
});

test("contention on unrelated vCPUs is not evidence against the render thread", () => {
  const host = [sample(10n, 0n), sample(20n, 10n), sample(110n, 40n)];
  const render = [{ cpu: 1, start: 10n * ms, end: 20n * ms }];
  const result = compareEmulatorCpu({ ...window, render }, host, exact);
  expect(result.deficit).toBe(240n * ms);
  expect(result.renderScheduled).toBe(10n * ms);
  expect(result.renderDeficit).toBe(0n);
});

test("bounds each scheduled span with the busiest possible host thread even after migration", () => {
  const host = [sample(10n, 0n), { at: 50n * ms, counters: [0n, 0n, 0n, 30n * ms] },
    { at: 110n * ms, counters: [50n * ms, 0n, 0n, 30n * ms] }];
  const render = [{ cpu: 1, start: 10n * ms, end: 50n * ms },
    { cpu: 2, start: 50n * ms, end: 110n * ms }];
  const result = compareEmulatorCpu({ ...window, render }, host, exact);
  expect(result.renderScheduled).toBe(100n * ms);
  expect(result.renderDeficit).toBe(20n * ms);
  expect(compareEmulatorCpu({ ...window, render: [] }, host, exact).renderScheduled).toBe(0n);
  expect(() => compareEmulatorCpu({ ...window, render: [...render, ...render] }, host, exact)).toThrow();
  expect(() => compareEmulatorCpu({ ...window, render: [{ ...window, cpu: 4 }] }, host, exact)).toThrow();
});

test("render bounds include clock uncertainty and reject overlapping host snapshots", () => {
  const host = [sample(9n, 0n), sample(10n, 1n), sample(110n, 81n), sample(111n, 101n)];
  const render = [{ cpu: 0, start: window.start, end: window.end }];
  const guest = { ...window, render };
  expect(compareEmulatorCpu(guest, host, exact).renderDeficit).toBe(20n * ms);
  expect(compareEmulatorCpu(guest, host, { min: -ms, max: ms }).renderDeficit).toBe(0n);
  const overlap = [{ ...sample(9n, 0n), until: 11n * ms }, ...host.slice(1)];
  expect(() => compareEmulatorCpu(guest, overlap, exact)).toThrow();
});
