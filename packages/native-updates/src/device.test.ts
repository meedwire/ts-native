import { describe, expect, test } from "bun:test";
import { cancel, closed, confirm, type DeviceState, downloading, ended, failed, firstState, health, heard, type Installed, neverDrew, opening, ready, reopened, settle, unused, wants } from "./device.ts";
import { Ledger } from "./ledger.ts";
import type { StepEvent } from "./steps.ts";

const version = (sequence: number, more: Partial<Installed> = {}): Installed => ({ release: "r" + sequence, sequence, folder: "f" + sequence, reversible: true, ...more });
const EMBEDDED: Installed = { release: "installer", sequence: 0, folder: "", reversible: true };
const start = (): DeviceState => firstState("a", EMBEDDED, 5000);
const get = (state: DeviceState, one: Installed): DeviceState => ready(downloading(state, one.release), one, 10, false);
const open = (state: DeviceState): DeviceState => opening(state, EMBEDDED);
/** Opened, confirmed and closed. */
const used = (state: DeviceState): DeviceState => closed(settle(confirm(open(state))));
const steps = (state: DeviceState): string[] => state.events.map((event) => event.kind === "step" ? event.release + " " + event.step + (event.undoneBy === undefined ? "" : " " + event.undoneBy) : "health");

describe("which version opens", () => {
  test("the one that is ready, only at the next opening, and it is confirmed once", () => {
    const got = get(open(start()), version(1));
    expect(got.current.release).toBe("installer");
    const now = open(closed(got));
    expect([now.current.release, now.trying]).toEqual(["r1", true]);
    expect(steps(confirm(confirm(now)))).toEqual(["r1 downloading", "r1 ready", "r1 opening", "r1 confirmed"]);
  });
  test("a crash at the opening goes back at once, with the code, and the bad one is over", () => {
    const { state, again } = ended(open(get(used(get(start(), version(1))), version(2))), 3221225477);
    expect([again, state.current.release, state.refused]).toEqual([true, "r1", ["r2"]]);
    expect(state.events.at(-1)).toMatchObject({ step: "undone", undoneBy: "crashed-opening", code: 3221225477 });
    expect(wants(state, "r2", 2)).toBe(false);
    expect(wants(state, "r3", 3)).toBe(true);
    expect(open(state).current.release).toBe("r1");
  });
  test("where nobody watches it, one opening that was cut is a crash; going out of sight and coming back is not", () => {
    const now = opening(get(used(get(start(), version(1))), version(2)), EMBEDDED, 1), away = opening(closed(now), EMBEDDED, 1);
    expect([away.current.release, away.trying]).toEqual(["r2", true]);
    expect(reopened(closed(now)).open).toBe(true);
    const back = opening(reopened(closed(now)), EMBEDDED, 1);
    expect([back.current.release, back.refused]).toEqual(["r1", ["r2"]]);
    expect(back.events.at(-1)).toMatchObject({ step: "undone", undoneBy: "crashed-opening" });
  });
  test("closing it before it is confirmed is no crash", () => {
    const { state, again } = ended(open(get(start(), version(1))), 0);
    expect([again, state.trying, open(state).current.release]).toEqual([false, true, "r1"]);
  });
  test("one that never draws goes back, and with nothing before it goes to the installer's", () => {
    const state = neverDrew(open(get(start(), version(1))));
    expect([state.current.release, steps(state).at(-1)]).toEqual(["installer", "r1 undone never-drew"]);
  });
  test("a power cut gets another chance; two in a row do not", () => {
    const first = open(get(start(), version(1))), second = open(first), third = open(second);
    expect([second.current.release, third.current.release]).toEqual(["r1", "installer"]);
  });
  test("three crashes soon after it was confirmed go back; a long use in between starts the count again", () => {
    let state = confirm(open(get(start(), version(1))));
    state = open(open(state));
    expect(state.current.release).toBe("r1");
    expect(open(state).current.release).toBe("installer");
    expect(steps(open(state)).at(-1)).toBe("r1 undone crashed-after");
    state = open(open(settle(state)));
    expect(state.current.release).toBe("r1");
  });
  test("one that writes data the version before cannot read never goes back by itself after it was confirmed", () => {
    let state = confirm(open(get(start(), version(1, { reversible: false }))));
    for (let time = 0; time < 5; time++) state = open(state);
    expect(state.current.release).toBe("r1");
    const stays = cancel(state, "r1").state;
    expect([open(stays).current.release, wants(stays, "r0", 0), wants(stays, "r2", 2)]).toEqual(["r1", false, true]);
    // Before that it may: it has not been used.
    expect(ended(open(get(start(), version(1, { reversible: false }))), 1).state.current.release).toBe("installer");
  });
  test("a newer installer wins over what came by the network, and an older one does not", () => {
    const state = used(get(start(), version(5)));
    expect(opening(state, { ...EMBEDDED, release: "i9", sequence: 9 }).current.release).toBe("i9");
    const older = opening(state, { ...EMBEDDED, release: "i3", sequence: 3 });
    expect([older.current.release, older.embedded.release]).toEqual(["r5", "i3"]);
  });
  test("the installer's own version has nowhere to go back to", () => {
    let state = open(start());
    for (let time = 0; time < 6; time++) state = open(state);
    expect([state.current.release, steps(state)]).toEqual(["installer", []]);
  });
});

describe("cancel", () => {
  test("ready and not used: it is thrown away and never opens", () => {
    const { state, inUse } = cancel(get(open(start()), version(1)), "r1");
    expect([inUse, state.next, steps(state).at(-1), open(closed(state)).current.release]).toEqual([false, null, "r1 canceled", "installer"]);
  });
  test("in use: the version before opens next, with no download, and an older one may be offered", () => {
    const using = used(get(used(get(start(), version(1))), version(2)));
    const { state, inUse } = cancel(open(using), "r2");
    expect([inUse, wants(using, "r0", 0), wants(state, "r0", 0), wants(state, "r1", 1)]).toEqual([true, false, true, false]);
    const back = open(closed(state));
    expect([back.current.release, steps(back).at(-1)]).toEqual(["r1", "r2 undone canceled"]);
  });
  test("both canceled: it does not go back to one that is canceled too", () => {
    const using = used(get(used(get(start(), version(1))), version(2)));
    expect(open(cancel(cancel(using, "r1").state, "r2").state).current.release).toBe("installer");
  });
});

describe("what waits for the server", () => {
  test("leaves when it was heard, and an answer that comes late changes nothing", () => {
    const state = get(start(), version(1)), [first = 0, second = 0] = state.events.map((event) => event.order);
    expect(heard(state, first).events.map((event) => event.order)).toEqual([second]);
    expect(heard(heard(state, second), first).events).toEqual([]);
  });
  test("a device that lost its state goes on above what the server knows", () => {
    const state = heard(get(start(), version(1)), 900);
    expect(state.events.map((event) => event.order)).toEqual([901, 902]);
    expect(downloading(state, "r2").order).toBe(903);
  });
  test("has a limit, and the steps stay longer than the health", () => {
    let state = downloading(start(), "r1");
    for (let time = 0; time < 500; time++) state = health(state, { opens: 1, crashes: 0, errors: 0, stalls: 0, openMs: 1, memory: 1 });
    expect([state.events.length, state.events[0]?.kind]).toEqual([200, "step"]);
  });
  test("folders that no version uses may go", () => {
    expect(unused(used(get(used(get(start(), version(1))), version(2))), ["f0", "f1", "f2", "f3"])).toEqual(["f0", "f3"]);
  });
});

test("whatever happens to it, a device opens a version it has, ends in a good one, and the book of the server agrees", () => {
  for (let seed = 1; seed <= 2000; seed++) {
    let bits = seed;
    const roll = (sides: number): number => { bits = Math.imul(bits ^ (bits >>> 15), 0x2c1b3c6d) + 0x9e3779b9 >>> 0; return ((bits ^ (bits >>> 13)) >>> 0) % sides; };
    const ledger = new Ledger(), bad = new Set<string>(), disk = new Set(["installer"]);
    let state = start(), published = 0;
    /** The power goes away before or after the disk has it. */
    const saved = (next: DeviceState): void => { if (roll(12) !== 0) state = next; };
    const send = (): void => {
      ledger.write({ kind: "events", at: 1, device: "a", events: state.events });
      if (roll(3) !== 0) saved(heard(state, ledger.lastOf("a")));
    };
    for (let day = 0; day < 25; day++) {
      if (roll(3) === 0) {
        published++;
        if (roll(3) === 0) bad.add("r" + published);
        const release = { id: "r" + published, version: "", channel: "c", platform: "p", sequence: published, compatibility: "", reversible: true };
        ledger.write({ kind: "publish", at: 1, release, percent: 100, brake: { devices: 9, share: 1 } });
      }
      const running = open(state);
      state = running;
      expect(disk.has(running.current.release)).toBe(true);
      expect(running.refused).not.toContain(running.current.release);
      if (bad.has(running.current.release) && running.trying) {
        if (roll(2) === 0) saved(ended(state, 11).state); else saved(neverDrew(state));
        continue;
      }
      saved(confirm(state));
      const newest = "r" + published;
      if (published > 0 && wants(state, newest, published)) {
        saved(downloading(state, newest));
        if (roll(4) === 0) saved(failed(state, newest, "network"));
        else { disk.add(newest); saved(ready(state, version(published), 1, false)); }
      }
      if (published > 0 && roll(9) === 0) {
        const gone = "r" + (1 + roll(published));
        if (!ledger.isCanceled(gone)) ledger.write({ kind: "cancel", at: 1, release: gone });
        saved(cancel(state, gone).state);
      }
      send();
      if (roll(3) !== 0) saved(closed(settle(state)));
    }
    // Quiet days: whatever was left half done ends.
    for (let day = 0; day < 4; day++) {
      state = open(state);
      if (state.trying) state = bad.has(state.current.release) ? open(ended(state, 11).state) : confirm(state);
      state = closed(settle(state));
    }
    expect(state.trying).toBe(false);
    expect(state.canceled).not.toContain(state.current.release);
    ledger.write({ kind: "events", at: 2, device: "a", events: state.events });
    const orders = state.events.map((event) => event.order);
    expect(orders).toEqual([...new Set(orders)].sort((a, b) => a - b));
    // The last thing the device did with each release is what the server shows.
    const last = new Map(state.events.filter((event): event is StepEvent => event.kind === "step").map((event) => [event.release, event.step] as const));
    for (const [release, step] of last) expect(ledger.devicesOf(release, 2)[0]?.now).toBe(step);
    if (state.current.release !== "installer") expect(ledger.devicesOf(state.current.release, 2)[0]?.now).toBe("confirmed");
  }
});
