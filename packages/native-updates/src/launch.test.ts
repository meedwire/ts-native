import { describe, expect, test } from "bun:test";
import { cancel, confirm, type DeviceState, firstState, type Installed, ready } from "./device.ts";
import { crashed, type End, launch, type System } from "./launch.ts";

const INSTALLER: Installed = { release: "installer", sequence: 0, folder: "", reversible: true };
const at = (n: number): Installed => ({ release: "r" + n, sequence: n, folder: "r" + n + "-" + n, reversible: true });
const OPEN: End = { how: "open" }, FAULT = 0xc0000005;

/** A machine where each version does what `does` says; one that is well confirms itself, as the app does. */
class Machine implements System {
  readonly ran: string[] = [];
  full = false;
  constructor(public state: DeviceState | null, readonly does: Record<string, End> = {}) {}
  load(): DeviceState | null { return this.state; }
  save(state: DeviceState): void { if (this.full) throw new Error("the disk is full"); this.state = state; }
  run(version: Installed, watch: boolean): End {
    this.ran.push(version.release + (watch ? " watched" : ""));
    const end = this.does[version.release] ?? OPEN;
    if (end.how === "open" && watch && this.state !== null) this.state = confirm(this.state);
    return end;
  }
  steps(): string[] { return (this.state?.events ?? []).map((one) => one.kind === "step" ? one.release + " " + one.step + (one.undoneBy === undefined ? "" : " " + one.undoneBy) : "health"); }
}
const with_ = (n: number, from = firstState("d", INSTALLER, 0)): DeviceState => ready(from, at(n), 1, false);
/** A device where the version 1 is confirmed and in use, and the 2 waits. */
function second(): DeviceState {
  const machine = new Machine(with_(1));
  launch(INSTALLER, machine);
  return with_(2, machine.state ?? undefined);
}

describe("the launcher", () => {
  test("opens the installer's version when there is no state, and does not wait for it", () => {
    const machine = new Machine(null);
    expect(launch(INSTALLER, machine)).toBe(0);
    expect(machine.ran).toEqual(["installer"]);
  });
  test("watches a new version once; confirmed, it opens and leaves", () => {
    const machine = new Machine(with_(1));
    launch(INSTALLER, machine);
    launch(INSTALLER, machine);
    expect(machine.ran).toEqual(["r1 watched", "r1"]);
    expect(machine.steps()).toEqual(["r1 ready", "r1 opening", "r1 confirmed"]);
  });
  test.each<[string, End, string]>([
    ["crashes when it opens", { how: "ended", code: FAULT, ms: 90_000 }, "crashed-opening"],
    ["ends early with an error", { how: "ended", code: 1, ms: 300 }, "crashed-opening"],
    ["says nothing", { how: "silent" }, "never-drew"],
    ["is not there", { how: "missing", code: 2 }, "missing"],
  ])("one that %s gives its place at once to the one before", (_, end, why) => {
    const machine = new Machine(second(), { r2: end });
    expect(launch(INSTALLER, machine)).toBe(0);
    expect(machine.ran).toEqual(["r2 watched", "r1"]);
    expect(machine.steps().slice(-2)).toEqual(["r2 opening", "r2 undone " + why]);
    launch(INSTALLER, machine);
    expect(machine.ran.slice(2)).toEqual(["r1"]);
  });
  test("a folder that went away of a version that was well goes back too, and says so", () => {
    const machine = new Machine(second());
    launch(INSTALLER, machine);
    machine.does["r2"] = { how: "missing", code: 3 };
    machine.does["r1"] = { how: "missing", code: 3 };
    machine.ran.length = 0;
    expect(launch(INSTALLER, machine)).toBe(0);
    expect(machine.ran).toEqual(["r2", "r1", "installer"]);
    expect(machine.steps().slice(-2)).toEqual(["r2 undone missing", "r1 undone missing"]);
  });
  test.each<[string, End]>([
    ["the machine goes off", { how: "leaving" }],
    ["the person ends it in the Task Manager", { how: "ended", code: 1, ms: 20_000 }],
    ["the session ends", { how: "ended", code: 0x40010004, ms: 100 }],
  ])("nobody is to blame when %s: the version gets another chance, and only one", (_, end) => {
    const machine = new Machine(second(), { r2: end });
    launch(INSTALLER, machine);
    expect(machine.ran).toEqual(["r2 watched"]);
    machine.does["r2"] = OPEN;
    launch(INSTALLER, machine);
    expect(machine.steps().at(-1)).toBe("r2 confirmed");
    const twice = new Machine(second(), { r2: end });
    launch(INSTALLER, twice);
    launch(INSTALLER, twice);
    launch(INSTALLER, twice);
    expect(twice.ran).toEqual(["r2 watched", "r2 watched", "r1"]);
  });
  test("closing the new version before it is confirmed is no crash", () => {
    const machine = new Machine(second(), { r2: { how: "ended", code: 0, ms: 500 } });
    for (let time = 0; time < 5; time++) launch(INSTALLER, machine);
    expect(machine.ran).toEqual(Array(5).fill("r2 watched"));
  });
  test("a canceled version gives its place at the next opening", () => {
    const machine = new Machine(second());
    launch(INSTALLER, machine);
    if (machine.state !== null) machine.state = cancel(machine.state, "r2").state;
    launch(INSTALLER, machine);
    expect(machine.ran.at(-1)).toBe("r1");
  });
  test("a full disk does not change the version, and the app opens", () => {
    const machine = new Machine(second());
    machine.full = true;
    expect(launch(INSTALLER, machine)).toBe(0);
    expect(machine.ran).toEqual(["r1"]);
  });
  test("the installer's own program missing is the only way not to open", () => {
    const gone: End = { how: "missing", code: 2 };
    expect(launch(INSTALLER, new Machine(null, { installer: gone }))).toBe(1);
    expect(launch(INSTALLER, new Machine(firstState("d", INSTALLER, 0), { installer: gone }))).toBe(1);
    expect(launch(INSTALLER, new Machine(second(), { r2: gone, r1: gone, installer: gone }))).toBe(1);
  });
  test("what is a crash", () => {
    expect([crashed(FAULT, 1e6), crashed(1, 100), crashed(1, 1e6), crashed(0, 1), crashed(0xc000013a, 1), crashed(0xe06d7363, 1e6), crashed(0xffffffff, 1e6)])
      .toEqual([true, true, false, false, false, true, false]);
  });
});
