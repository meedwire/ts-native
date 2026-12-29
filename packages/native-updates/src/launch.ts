// What the launcher decides. It opens the version of the moment, watches a new one until the app says it is well, and goes back when it does not.
// Everything here is written to the disk before it is done: the power may go at any line. How a program starts is of each system (`System`).
import { type DeviceState, ended, type Installed, missing, neverDrew, opening } from "./device.ts";

/** What the installer says of itself, in `version.json`, beside the version it brought. */
export interface Shipped {
  /** Of the app, as the system knows it: where its updates stay. */
  readonly id: string;
  /** The program, inside the folder of a version: the same in all of them. Empty where the system opens it by another name. */
  readonly program: string;
  /** Of the version, as people call it. */
  readonly number: string;
  readonly version: Installed;
}

/** What the app gets from the launcher that opened it (`launched`). */
export interface Launched {
  /** Where the updates stay, and where the version of the installer is. */
  readonly folder: string;
  readonly installed: string;
  readonly shipped: Shipped;
  /** What else of the installer a version needs as it was (`compatibilityOf`). */
  readonly host: string;
  /** The launcher may leave: this version works. */
  well(): void;
  /** Another opening waits for this one to close: the app closes right after. False when it could not start. */
  again(): boolean;
}

export type End =
  /** The app said that it is well; or nobody waits for it to say so. It stays open. */
  | { readonly how: "open" }
  /** The program did not even start. */
  | { readonly how: "missing"; readonly code: number }
  | { readonly how: "ended"; readonly code: number; readonly ms: number }
  /** The time to say that it is well passed, and the launcher ended it. */
  | { readonly how: "silent" }
  /** The machine is going off, or the person is leaving: nobody is to blame for the end. */
  | { readonly how: "leaving" };

export interface System {
  /** How many openings of a new version may be cut before it goes back; without it, what `opening` says. */
  readonly cuts?: number;
  load(): DeviceState | null;
  /** Throws when the disk does not take it. */
  save(state: DeviceState): void;
  /** Opens a version. With `watch`, comes back only when it is known how it went. */
  run(version: Installed, watch: boolean): End;
}

/** An end with a code this early is of the program. Later it may be the person, in the Task Manager: that counts as an opening that was cut. */
const EARLY_MS = 10_000;
/** What Windows gives to a program it ends for having failed: a status of the system (0xC…) or an exception that nobody took (0xE…). Ctrl+C and the end of
 * a session are among them and do not count; 0xFFFFFFFF is a -1, which is what who ends another program by force gives. */
const FAULT = 0xc0000000, PAST_FAULTS = 0xf0000000, CTRL_C = 0xc000013a, SESSION_ENDED = 0x40010004;
/** From a new version to the one before, to one more before, to the installer's. */
const MOST = 4;

export function crashed(code: number, ms: number): boolean {
  if (code === 0 || code === CTRL_C || code === SESSION_ENDED) return false;
  return (code >= FAULT && code < PAST_FAULTS) || ms < EARLY_MS;
}

/** The code the launcher ends with: 0 when some version opened. */
export function launch(embedded: Installed, system: System): number {
  for (let left = MOST; left > 0; left--) {
    const saved = system.load();
    // The app never ran, or the state was lost: it makes another one.
    if (saved === null) break;
    const state = opening(saved, embedded, system.cuts);
    // A disk that does not take the state cannot change version either: what was open before opens again.
    try { system.save(state); } catch { return system.run(saved.current, false).how === "missing" ? alone(embedded, system) : 0; }
    const end = system.run(state.current, state.trying);
    if (end.how === "open" || end.how === "leaving") return 0;
    // The app wrote while it was open.
    const now = system.load() ?? state;
    let after = now;
    if (end.how === "silent") after = neverDrew(now);
    else if (end.how === "missing") {
      if (state.current.folder === "") return 1;
      after = missing(now, end.code);
    } else {
      const { state: next, again } = crashed(end.code, end.ms) || end.code === 0 ? ended(now, end.code) : { state: now, again: false };
      if (!again) {
        if (next !== now) try { system.save(next); } catch { /* It counts as an opening that was cut. */ }
        return 0;
      }
      after = next;
    }
    try { system.save(after); } catch { break; }
  }
  return alone(embedded, system);
}

/** The version of the installer, with nobody watching: the last way out. */
function alone(embedded: Installed, system: System): number { return system.run(embedded, false).how === "missing" ? 1 : 0; }
