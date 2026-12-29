import { describe, expect, test } from "bun:test";
import { type Asking, type Entry, Ledger, lot, type Release, SILENT_AFTER } from "./ledger.ts";
import type { DeviceEvent, Step, StepEvent } from "./steps.ts";

const MINUTE = 60_000;
const release = (sequence: number, more: Partial<Release> = {}): Release =>
  ({ id: "r" + sequence, version: "2.0." + sequence, channel: "production", platform: "windows", sequence, compatibility: "w1", reversible: true, ...more });
const asking = (device: string, running = "installer", sequence = 0, more: Partial<Asking> = {}): Asking =>
  ({ device, label: "", channel: "production", platform: "windows", compatibility: "w1", running, sequence, ...more });
const step = (order: number, name: Step, release = "r1", more: Partial<StepEvent> = {}): StepEvent => ({ kind: "step", order, release, step: name, ...more });

/** A book, and the entries that made it. */
class Told {
  readonly ledger = new Ledger();
  readonly entries: Entry[] = [];
  at = 1000;
  write(entry: Entry): this { this.ledger.write(entry); this.entries.push(entry); return this; }
  publish(sequence: number, percent = 100, brake = { devices: 1000, share: 1 }, more: Partial<Release> = {}): this {
    return this.write({ kind: "publish", at: this.at, release: release(sequence, more), percent, brake });
  }
  ask(one: Asking): string | undefined {
    this.write({ kind: "ask", at: this.at, asking: one });
    return this.ledger.offerTo(one)?.id;
  }
  hear(device: string, ...events: DeviceEvent[]): this { return this.write({ kind: "events", at: this.at, device, events }); }
}

describe("what a device is offered", () => {
  test("the newest of its channel, platform and compatibility, and never one it already passed", () => {
    const told = new Told().publish(1).publish(2).publish(3, 100, undefined, { channel: "test" }).publish(4, 100, undefined, { compatibility: "w2" });
    expect(told.ask(asking("a"))).toBe("r2");
    expect(told.ask(asking("a", "r1", 1))).toBe("r2");
    expect(told.ask(asking("a", "r2", 2))).toBeUndefined();
    expect(told.ask(asking("a", "newer installer", 9))).toBeUndefined();
    expect(told.ask(asking("a", "r2", 2, { channel: "test" }))).toBe("r3");
    expect(told.ask(asking("a", "x", 0, { platform: "android" }))).toBeUndefined();
  });
  test("paused offers the one before; resumed, itself again", () => {
    const told = new Told().publish(1).publish(2).write({ kind: "pause", at: 0, release: "r2", by: "person" });
    expect(told.ask(asking("a"))).toBe("r1");
    expect(told.ask(asking("b", "r1", 1))).toBeUndefined();
    told.write({ kind: "resume", at: 0, release: "r2" });
    expect(told.ask(asking("b", "r1", 1))).toBe("r2");
  });
  test("canceled is never offered again, and who uses it may go to one of lower sequence", () => {
    const told = new Told().publish(1).publish(2).write({ kind: "cancel", at: 0, release: "r2" });
    expect(told.ledger.isCanceled("r2")).toBe(true);
    expect(told.ask(asking("a", "r2", 2))).toBe("r1");
    expect(() => told.write({ kind: "resume", at: 0, release: "r2" })).toThrow("no way back");
  });
  test("canceled, and with data that the one before cannot read: who uses it only goes up", () => {
    const told = new Told().publish(1).publish(2, 100, undefined, { reversible: false }).write({ kind: "cancel", at: 0, release: "r2" });
    expect(told.ask(asking("a", "r2", 2))).toBeUndefined();
    expect(told.publish(3).ask(asking("a", "r2", 2))).toBe("r3");
  });
  test("one that the device went back from is not offered to it, and to the others it is", () => {
    const told = new Told().publish(1).hear("a", step(1, "opening"), step(2, "undone", "r1", { undoneBy: "crashed-opening" }));
    expect(told.ask(asking("a"))).toBeUndefined();
    expect(told.ask(asking("b"))).toBe("r1");
  });
  test("raising the percentage keeps who was in, and the lots are spread", () => {
    const names = Array.from({ length: 4000 }, (_, at) => "device-" + at);
    const inside = (percent: number): string[] => { const told = new Told().publish(1, percent); return names.filter((name) => told.ask(asking(name)) === "r1"); };
    const few = inside(5), some = inside(25);
    expect(few.every((name) => some.includes(name))).toBe(true);
    expect(Math.abs(few.length - 200)).toBeLessThan(60);
    expect(Math.abs(some.length - 1000)).toBeLessThan(120);
    expect(inside(0)).toEqual([]);
    expect(inside(100).length).toBe(4000);
    // Another release draws again: the same stores are not always the first.
    expect(names.filter((name) => lot(name, "r1") < 5 && lot(name, "r2") < 5).length).toBeLessThan(30);
  });
  test("a sequence that does not grow is refused, and changes nothing", () => {
    const told = new Told().publish(5);
    expect(() => told.publish(5, 100, undefined, { id: "other" })).toThrow("already has 5");
    expect(told.ledger.releases(0).map((one) => one.release.id)).toEqual(["r5"]);
  });
});

describe("what the book says", () => {
  test("the whole way of a good device", () => {
    const told = new Told().publish(1);
    told.ask(asking("a", "installer", 0, { label: "Loja 7" }));
    told.hear("a", step(1, "downloading"), step(2, "ready", "r1", { bytes: 71_000, whole: false }), step(3, "opening"), step(4, "confirmed"));
    const { offered, downloaded, opened, confirmed, failed, undone, silent, using } = told.ledger.summary("r1", told.at);
    expect({ offered, downloaded, opened, confirmed, failed, undone, silent, using }).toEqual({ offered: 1, downloaded: 1, opened: 1, confirmed: 1, failed: 0, undone: 0, silent: 0, using: 1 });
    expect(told.ledger.devicesOf("r1", told.at)[0]).toMatchObject({ device: "a", label: "Loja 7", bytes: 71_000, whole: false, now: "confirmed" });
  });
  test("who failed, who went back, and why, with the device of each", () => {
    const told = new Told().publish(1);
    told.hear("a", step(1, "failed", "r1", { failedAt: "checksum" })).hear("b", step(1, "failed", "r1", { failedAt: "network" }));
    told.hear("c", step(1, "ready"), step(2, "opening"), step(3, "undone", "r1", { undoneBy: "crashed-opening", code: 139 }));
    told.hear("d", step(1, "ready"), step(2, "opening"), step(3, "confirmed"), step(4, "undone", "r1", { undoneBy: "crashed-after" }));
    const summary = told.ledger.summary("r1", told.at);
    expect([summary.failed, summary.undone, summary.confirmed, summary.using]).toEqual([2, 2, 1, 0]);
    expect(summary.undoings).toEqual([{ name: "crashed-after", devices: 1 }, { name: "crashed-opening", devices: 1 }]);
    expect(told.ledger.devicesOf("r1", told.at).find((one) => one.device === "c")).toMatchObject({ now: "undone", undoneBy: "crashed-opening", code: 139 });
  });
  test("who opened it and was not heard from again is silent, until it speaks", () => {
    const told = new Told().publish(1).hear("a", step(1, "opening"));
    const later = told.at + SILENT_AFTER;
    expect(told.ledger.summary("r1", later - 1).silent).toBe(0);
    expect(told.ledger.summary("r1", later).silent).toBe(1);
    told.at = later + MINUTE;
    told.hear("a", step(2, "confirmed"));
    expect(told.ledger.summary("r1", told.at + SILENT_AFTER).silent).toBe(0);
  });
  test("a device that tried again after a failure counts in both, once each", () => {
    const told = new Told().publish(1).hear("a", step(1, "failed", "r1", { failedAt: "network" }), step(2, "failed", "r1", { failedAt: "network" }), step(3, "ready"), step(4, "opening"), step(5, "confirmed"));
    expect(told.ledger.summary("r1", told.at)).toMatchObject({ failed: 1, confirmed: 1, using: 1 });
  });
  test("health adds up, and the worst opening and memory stay", () => {
    const one = (order: number, openMs: number): DeviceEvent => ({ kind: "health", order, release: "r1", opens: 2, crashes: 1, errors: 3, stalls: 0, openMs, memory: 90 });
    const told = new Told().publish(1).hear("a", one(1, 800), one(2, 500), one(2, 9999));
    expect(told.ledger.summary("r1", told.at).health).toEqual({ opens: 4, crashes: 2, errors: 6, stalls: 0, openMs: 800, memory: 90 });
  });
});

describe("the brake", () => {
  const brake = { devices: 4, share: 0.25 };
  const bad = (told: Told, device: string): Told => told.hear(device, step(1, "opening"), step(2, "undone", "r1", { undoneBy: "crashed-opening" }));
  const good = (told: Told, device: string): Told => told.hear(device, step(1, "opening"), step(2, "confirmed"));
  test("waits for the minimum of devices, then stops above the share, not at it", () => {
    const told = new Told().publish(1, 100, brake);
    bad(told, "a");
    good(told, "b"); good(told, "c");
    expect(told.ledger.toBrake(told.at)).toEqual([]);
    good(told, "d");
    expect(told.ledger.toBrake(told.at)).toEqual([]);
    bad(told, "e");
    expect(told.ledger.toBrake(told.at)).toEqual(["r1"]);
    told.write({ kind: "pause", at: told.at, release: "r1", by: "brake" });
    expect(told.ledger.toBrake(told.at)).toEqual([]);
    expect(told.ledger.summary("r1", told.at).state).toBe("braked");
    expect(told.ask(asking("z"))).toBeUndefined();
  });
  test("counts the silent, and not the network nor who was sent back on purpose", () => {
    const told = new Told().publish(1, 100, { devices: 2, share: 0 });
    for (const device of ["a", "b", "c"]) told.hear(device, step(1, "failed", "r1", { failedAt: "network" }));
    for (const device of ["d", "e"]) told.hear(device, step(1, "confirmed"), step(2, "undone", "r1", { undoneBy: "canceled" }));
    expect(told.ledger.toBrake(told.at)).toEqual([]);
    told.hear("f", step(1, "opening"));
    expect(told.ledger.toBrake(told.at + SILENT_AFTER)).toEqual(["r1"]);
  });
});

describe("whatever the network does to the events", () => {
  /** Numbers that repeat from a seed. */
  function dice(seed: number): (sides: number) => number {
    let state = seed;
    return (sides) => { state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9 >>> 0; return ((state ^ (state >>> 13)) >>> 0) % sides; };
  }
  const STEPS: readonly Step[] = ["downloading", "ready", "opening", "confirmed", "failed", "undone", "canceled"];

  test("sent again, in any grouping, they give the book of the first time; and the entries make it again", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const roll = dice(seed), once = new Told().publish(1).publish(2), again = new Told().publish(1).publish(2);
      for (const device of ["a", "b", "c"]) {
        const events = Array.from({ length: 1 + roll(12) }, (_, at): StepEvent => step(at + 1, STEPS[roll(STEPS.length)] ?? "ready", "r" + (1 + roll(2))));
        for (const event of events) once.hear(device, event);
        // The device sends what it has until the server says it heard; the answer may be lost at any moment.
        let heard = 0;
        while (heard < events.length) {
          const until = heard + 1 + roll(events.length - heard);
          const batch = events.slice(heard, until);
          if (roll(3) === 0) batch.reverse();
          again.hear(device, ...batch);
          if (roll(2) === 0) heard = again.ledger.lastOf(device);
        }
      }
      expect(again.ledger.releases(again.at)).toEqual(once.ledger.releases(once.at));
      const copy = new Ledger();
      for (const entry of again.entries) copy.write(JSON.parse(JSON.stringify(entry)));
      expect(copy.releases(again.at)).toEqual(again.ledger.releases(again.at));
      for (const id of ["r1", "r2"]) expect(copy.devicesOf(id, again.at)).toEqual(again.ledger.devicesOf(id, again.at));
    }
  });
});
