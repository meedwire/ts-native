import { plugin } from "bun";
import { expect, test } from "bun:test";
import type { LockSystem } from "./locks-types.ts";

plugin({ name: "native modules of the locks", setup(build) { build.module("native:string", () => ({ exports: {}, loader: "object" })); } });
const { LockQueue } = await import("./locks-queue.ts"), { locks } = await import("./locks.ts");

/** Lets every promise that can end now end. */
const settled = (): Promise<void> => new Promise((done) => { setTimeout(done, 0); });
async function nameOf(run: Promise<unknown>): Promise<string> {
  try { await run; } catch (error) { return error instanceof Error ? error.name : String(error); }
  return "nothing";
}
function gate() {
  let open = (): void => {};
  return { until: new Promise<void>((done) => { open = done; }), open: (): void => { open(); } };
}

test("the requests of a name go in order, the shared ones that are together at once, and never inside request", async () => {
  const got: string[] = [], first = gate(), readers = gate();
  const all = [
    locks.request("order", async () => { got.push("one"); await first.until; got.push("one ends"); }),
    locks.request("order", { mode: "shared" }, async () => { got.push("read a"); await readers.until; }),
    locks.request("order", { mode: "shared" }, async () => { got.push("read b"); await readers.until; }),
    locks.request("order", () => { got.push("two"); }),
    locks.request("order", { mode: "shared" }, () => { got.push("read c"); }),
    locks.request("other", () => { got.push("other"); }),
  ];
  expect(got).toEqual([]);
  await settled();
  expect(got).toEqual(["one", "other"]);
  first.open();
  await settled();
  expect(got).toEqual(["one", "other", "one ends", "read a", "read b"]);
  readers.open();
  await Promise.all(all);
  expect(got.slice(5)).toEqual(["two", "read c"]);
});

test("request gives what the callback gives, and an error of it ends the lock", async () => {
  expect(await locks.request("result", async ({ name, mode }) => `${name} ${mode}`)).toBe("result exclusive");
  expect(await nameOf(locks.request("result", () => { throw new RangeError("no"); }))).toBe("RangeError");
  expect(await locks.request("result", { ifAvailable: true }, (lock) => lock?.name)).toBe("result");
});

test("ifAvailable does not wait, and a signal takes a request out of the line and not a lock from who has it", async () => {
  const held = gate(), giveUp = new AbortController(), own = new AbortController(), got: string[] = [];
  const first = locks.request("busy", { signal: own.signal }, async () => { await held.until; return "done"; });
  await settled();
  own.abort();
  expect(await locks.request("busy", { ifAvailable: true }, (lock) => lock)).toBeNull();
  const second = nameOf(locks.request("busy", { signal: giveUp.signal }, () => { got.push("second"); })), third = locks.request("busy", () => { got.push("third"); });
  giveUp.abort();
  expect(await second).toBe("AbortError");
  held.open();
  expect(await first).toBe("done");
  await third;
  expect(got).toEqual(["third"]);
});

test("what the browser refuses", async () => {
  const { signal } = new AbortController(), run = (): void => {};
  expect(await nameOf(locks.request("-name", run))).toBe("NotSupportedError");
  expect(await nameOf(locks.request("name", { signal, ifAvailable: true }, run))).toBe("NotSupportedError");
  expect(await nameOf(locks.request("name", { signal: AbortSignal.abort(new RangeError("late")) }, run))).toBe("RangeError");
});

test("another process: only the first of the line asks, and what gives up while it asks lets the next one ask", async () => {
  const got: string[] = [], giveUp = new AbortController();
  let isTheirs = true, asked = 0, ended = 0, wake = (): void => {};
  const system: LockSystem = {
    claim: () => {
      asked++;
      return { isTaken: () => !isTheirs, letGo: () => { ended++; } };
    },
    changes: () => new Promise((done) => { wake = done; }),
    poke: () => { wake(); },
  };
  const queue = new LockQueue(system);
  const first = nameOf(queue.enter("a", false, false, giveUp.signal)), second = queue.enter("a", false, false, undefined).then((held) => { got.push("second"); return held; });
  expect(await queue.enter("a", false, true, undefined)).toBeUndefined();
  await settled();
  expect(asked).toBe(1);
  giveUp.abort();
  expect(await first).toBe("AbortError");
  await settled();
  expect([asked, ended, got.length]).toEqual([2, 1, 0]);
  isTheirs = false;
  wake();
  (await second)?.leave();
  expect([asked, ended, got.length]).toEqual([2, 2, 1]);
});
