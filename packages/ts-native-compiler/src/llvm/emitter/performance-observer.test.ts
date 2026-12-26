// See `./README.md` for maintenance contracts and parity rules.
import { expect, test } from "bun:test";
import { build, HOST_ARM64 } from "./numeric/with-and-without.ts";

const CLOCK = `import { performance } from "native:performance";
export function clock(): number { return performance.timeOrigin + performance.now(); }`;
const MAIN = `import { console } from "native:console";
import { clock } from "./clock";
import { performance, twice } from "./routes";
function squares(n: number): number { let sum = 0; for (let i = 0; i < n; i += 1) sum += i * i * 0.5; return sum; }
console.log(clock() > 0, performance.now(), performance.get(), twice({ now: () => 4 }), squares(10));`;
const ROUTES = `export const performance = { now: (): number => 7, get: (): string => "routes" };
export function twice(performance: { now: () => number }): number { return performance.now() * 2; }`;

test.if(HOST_ARM64)("a name of the program that is also the name of the clock elsewhere is not the clock", () => {
  const { assembly, output } = build(MAIN, { NTSC_NUM_LANE: "1" }, { clock: CLOCK, routes: ROUTES });
  expect(output).toBe("true 7 routes 8 142.5\nexit 0");
  expect(assembly).not.toContain("__ntsc_performance_tick");
  expect(assembly).toContain("__ntsc_num_squares");
}, 60000);

test.if(HOST_ARM64)("an observer turns the ticks on; keeping the clock's object somewhere does not", () => {
  const watched = build(`import { console } from "native:console";
import { performance as clock, PerformanceObserver } from "native:performance";
PerformanceObserver((list) => { console.log(list.getEntries().length); }).observe({ entryTypes: ["mark"] });
clock.mark("a");
let turns = 0;
for (let i = 0; i < 3; i += 1) turns += i;
console.log("end", turns);`, {});
  expect(watched.output).toBe("1\nend 3\nexit 0");
  const kept = build(`import { console } from "native:console";
import { performance } from "native:performance";
const clocks = [performance], named = { performance };
console.log(clocks[0]!.now() > 0, named.performance.now() > 0);`, {});
  expect(kept.output).toBe("true true\nexit 0");
  expect(kept.assembly).not.toMatch(/^\s*bl __ntsc_performance_tick/m);
}, 60000);
