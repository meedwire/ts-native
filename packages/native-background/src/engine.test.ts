import { plugin } from "bun";
import { describe, expect, test } from "bun:test";
import type { Fire } from "./engine.ts";

plugin({
  name: "native modules of native-background",
  setup(build) {
    build.module("native:json", () => ({ exports: { JSON }, loader: "object" }));
    build.module("native:map", () => ({ exports: { Map }, loader: "object" }));
    build.module("native:console", () => ({ exports: { console: { error() {} } }, loader: "object" }));
  },
});
const { Engine, FIRST_WAIT } = await import("./engine.ts");
const { fire, listen, unlisten } = await import("./worker-events.ts");
const MINUTE = 60_000;

/** A machine: a clock moved by hand, a file, and programs that open and die over it. */
function machine() {
  const it = { now: 1_000_000, text: undefined as string | undefined, wake: undefined as number | undefined, online: true, said: [] as string[] };
  const open = (fire: Fire) => {
    const program = { later: { run: () => {}, at: Infinity } };
    const engine = new Engine({
      file: { read: () => it.text, write: (text) => { it.text = text; }, alone: (run) => run() },
      now: () => it.now,
      later: (run, ms) => { program.later = { run, at: it.now + ms }; },
      wakeAt: (at) => { it.wake = at; },
      isOnline: () => it.online,
      say: (problem) => { it.said.push(problem); },
    }, fire);
    return { engine, program };
  };
  return { it, open };
}
const turns = async (): Promise<void> => { for (let at = 0; at < 8; at++) await Promise.resolve(); };

describe("the queue", () => {
  test("a tag runs once in an open app, and leaves nothing behind", async () => {
    const { it, open } = machine(), ran: string[] = [], { engine } = open(async (tag) => { ran.push(tag); });
    engine.begin();
    engine.add("send");
    engine.add("send");
    engine.add("other");
    expect(engine.tags(false)).toEqual(["send", "other"]);
    expect(ran).toEqual([]);
    await engine.work();
    expect(ran).toEqual(["send", "other"]);
    expect(engine.tags(false)).toEqual([]);
    expect(it.wake).toBeUndefined();
  });

  test("tries three times, waits 5 and 15 minutes, and says which is the last", async () => {
    const { it, open } = machine(), chances: boolean[] = [], began = it.now;
    const failing: Fire = async (_tag, _periodic, last) => { chances.push(last); throw new Error("no server"); };
    open(failing).engine.add("send");
    await open(failing).engine.work();
    expect(it.wake).toBe(began + 5 * MINUTE);
    it.now += 4 * MINUTE;
    await open(failing).engine.work();
    expect(chances).toEqual([false]);
    it.now += MINUTE;
    await open(failing).engine.work();
    expect(it.wake).toBe(it.now + 15 * MINUTE);
    it.now += 15 * MINUTE;
    await open(failing).engine.work();
    expect(chances).toEqual([false, false, true]);
    expect(it.wake).toBeUndefined();
    expect(it.said.at(-1)).toContain("try 3 of 3: no server");
  });

  test("a program that dies in the middle leaves the next try asked for", async () => {
    const { it, open } = machine(), dead = open(() => new Promise(() => {})).engine, ran: string[] = [];
    dead.add("send");
    void dead.work();
    await turns();
    expect(it.wake).toBe(it.now + FIRST_WAIT);
    it.now += FIRST_WAIT;
    await open(async (tag) => { ran.push(tag); }).engine.work();
    expect(ran).toEqual(["send"]);
  });

  test("a tag whose program dies in each of the three tries is given up, and runs again only if it is asked for again", async () => {
    const { it, open } = machine(), chances: boolean[] = [];
    const deadly: Fire = (_tag, _periodic, last) => { chances.push(last); return new Promise(() => {}); };
    open(deadly).engine.add("send");
    for (let opening = 0; opening < 5; opening++) {
      void open(deadly).engine.work();
      await turns();
      it.now = it.wake ?? it.now;
    }
    expect(chances).toEqual([false, false, true]);
    expect(it.wake).toBeUndefined();
    expect(it.said).toEqual(['"send" is given up: the program ended in the middle of try 3 of 3']);
    const { engine } = open(deadly);
    expect(engine.tags(false)).toEqual([]);
    engine.add("send");
    void engine.work();
    await turns();
    expect(chances).toEqual([false, false, true, false]);
  });

  test("a tag that is asked for again while it runs runs again, and one that waits for a new try runs now", async () => {
    const { it, open } = machine(), ends: ((error?: Error) => void)[] = [];
    const { engine } = open(() => new Promise((done, refuse) => { ends.push((error) => { if (error === undefined) done(); else refuse(error); }); }));
    engine.begin();
    engine.add("send");
    await turns();
    engine.add("send");
    ends[0]?.();
    await turns();
    expect(ends.length).toBe(2);
    ends[1]?.(new Error("no"));
    await turns();
    expect(it.wake).toBe(it.now + FIRST_WAIT);
    engine.add("send");
    await turns();
    expect(ends.length).toBe(3);
    ends[2]?.();
    await turns();
    expect(engine.tags(false)).toEqual([]);
  });

  test("without a network it waits, and does not lose a try", async () => {
    const { it, open } = machine(), ran: boolean[] = [], { engine, program } = open(async (_tag, _periodic, last) => { ran.push(last); });
    it.online = false;
    engine.begin();
    engine.add("send");
    await engine.work();
    expect(ran).toEqual([]);
    expect(it.wake).toBe(it.now);
    it.online = true;
    it.now = program.later.at;
    program.later.run();
    await engine.work();
    expect(ran).toEqual([false]);
  });

  test("an interval runs again and again, also after a failure: the same one does not put it off, and another one counts from the last run", async () => {
    const { it, open } = machine(), began = it.now;
    let ran = 0;
    const refresh: Fire = async (_tag, periodic) => { expect(periodic).toBe(true); ran++; if (ran === 1) throw new Error("no"); };
    open(refresh).engine.addPeriodic("refresh", 15 * MINUTE);
    it.now += 10 * MINUTE;
    open(refresh).engine.addPeriodic("refresh", 15 * MINUTE);
    expect(it.wake).toBe(began + 15 * MINUTE);
    open(refresh).engine.addPeriodic("refresh", 20 * MINUTE);
    expect(it.wake).toBe(began + 20 * MINUTE);
    for (const times of [1, 2]) {
      it.now = it.wake ?? 0;
      await open(refresh).engine.work();
      expect(ran).toBe(times);
      expect(it.wake).toBe(it.now + 20 * MINUTE);
    }
    const { engine } = open(refresh);
    engine.add("refresh");
    engine.removePeriodic("refresh");
    expect([engine.tags(true), engine.tags(false)]).toEqual([[], ["refresh"]]);
  });

  test("the word of the system ends the wait for what runs, and nothing else starts until the app is seen to go on", async () => {
    const { it, open } = machine(), ran: string[] = [], { engine, program } = open((tag) => { ran.push(tag); return new Promise(() => {}); });
    engine.begin();
    engine.add("send");
    const working = engine.work();
    await turns();
    engine.stop();
    await working;
    engine.add("other");
    await turns();
    expect(ran).toEqual(["send"]);
    expect(it.wake).toBe(it.now);
    expect(program.later.at - it.now).toBe(10_000);
    it.now += 10_000;
    program.later.run();
    await turns();
    expect(ran).toEqual(["send", "other"]);
  });
});

test("an event ends with all that it was given to wait for, and only a rejection of these is a failure", async () => {
  const heard: string[] = [];
  let late: () => void = () => {};
  const listener = (event: { readonly tag: string; waitUntil(ends: Promise<unknown>): void }): void => {
    event.waitUntil((async () => {
      await Promise.resolve();
      event.waitUntil(Promise.resolve().then(() => { heard.push(event.tag); }));
    })());
    late = () => { event.waitUntil(Promise.resolve()); };
    throw new Error("only said");
  };
  listen("sync", listener);
  listen("sync", listener);
  await fire("sync", "send");
  expect(heard).toEqual(["send"]);
  expect(late).toThrow("the event is over");
  unlisten("sync", listener);
  listen("sync", (event) => { event.waitUntil(Promise.reject(new Error("no server"))); });
  await expect(fire("sync", "send")).rejects.toThrow("no server");
  expect(heard.length).toBe(1);
});
