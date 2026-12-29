import { expect, test } from "bun:test";
import { onStall, takeWork, workEnds, workSoFar, workStarts } from "./work.ts";

function busy(ms: number, frame: boolean): void {
  workStarts();
  const until = performance.now() + ms;
  while (performance.now() < until) {}
  workEnds(frame);
}

test("frames, slow ones and stops are counted since the last reading, and who asked hears the long ones", () => {
  const heard: number[] = [];
  takeWork();
  const before = workSoFar();
  onStall(255, (ms) => { heard.push(ms); });
  busy(0, true);
  busy(40, true);
  busy(40, false);
  busy(260, false);
  const work = takeWork();
  expect([work.frames, work.slow, work.stuck]).toEqual([2, 1, 1]);
  expect(work.longest).toBeGreaterThanOrEqual(260);
  expect(heard).toEqual([work.longest]);
  expect(takeWork()).toEqual({ frames: 0, slow: 0, stuck: 0, longest: 0 });
  expect(workSoFar()).toEqual({ frames: before.frames + 2, stuck: before.stuck + 1 });
  onStall(Infinity, () => {});
});
