// What a device remembers of its updates, and which version opens next. Nothing here touches the disk or the network: a state goes in, another comes out.
//
// The state and the events that wait for the server are one text, written at once, so they cannot disagree after a power cut.
// Two programs write it, never at the same time: the launcher while the app is not running, and the app while it is.
import type { DeviceEvent, Extra, FailedAt, HealthEvent, StepEvent, UndoneBy } from "./steps.ts";

/** A version on the disk. */
export interface Installed {
  readonly release: string;
  readonly sequence: number;
  /** Its folder, inside that of the versions; empty for the one that came with the installer. */
  readonly folder: string;
  readonly reversible: boolean;
  readonly extra?: Extra;
}

export interface DeviceState {
  readonly device: string;
  /** Of the last event made. */
  readonly order: number;
  readonly events: readonly DeviceEvent[];
  /** The one that came with the installer: never erased, and the last way out. */
  readonly embedded: Installed;
  readonly current: Installed;
  /** The last one confirmed before the current: where to go back to. */
  readonly before: Installed | null;
  /** Whole and checked on the disk, for the next opening. */
  readonly next: Installed | null;
  /** The current one was not confirmed yet. */
  readonly trying: boolean;
  /** The app is open, or ended without saying so. */
  readonly open: boolean;
  /** Openings in a row that ended before `settle` without the app closing by itself. */
  readonly cut: number;
  /** Releases that went back in this device: never again here. */
  readonly refused: readonly string[];
  /** Releases that the publisher canceled. */
  readonly canceled: readonly string[];
  readonly extra?: Extra;
}

/** An opening that nobody saw end (the power, the system) gets another chance; the second one in a row, or the third after it was confirmed, does not. */
const CUTS_TRYING = 2, CUTS_CONFIRMED = 3;
/** Older ones leave first: a device that never reaches the server must not fill the disk. */
const MOST_EVENTS = 200, MOST_NAMES = 50;

/** The first state of a device. `now` starts the order of the events, so that one that lost its state goes on above the old ones. */
export function firstState(device: string, embedded: Installed, now: number): DeviceState {
  return {
    device, order: Math.floor(now / 1000), events: [], embedded, current: embedded, before: null, next: null, trying: false, open: false, cut: 0, refused: [], canceled: [],
  };
}

type StepNews = Omit<StepEvent, "kind" | "order">;

function told(state: DeviceState, news: StepNews): DeviceState {
  const order = state.order + 1;
  return { ...state, order, events: kept(state.events, { kind: "step", order, ...news }) };
}

/** Health is what goes first when there is no room: a step says what happened to an update, and is needed. */
function kept(events: readonly DeviceEvent[], one: DeviceEvent): DeviceEvent[] {
  const all = [...events, one];
  if (all.length <= MOST_EVENTS) return all;
  const health = all.findIndex((event) => event.kind === "health");
  all.splice(Math.max(health, 0), 1);
  return all;
}

function named(names: readonly string[], one: string): string[] {
  return names.includes(one) ? [...names] : [...names.slice(-MOST_NAMES + 1), one];
}

/** Back to the version before, or to the one of the installer. */
function undo(state: DeviceState, by: UndoneBy, code?: number): DeviceState {
  const { current, embedded } = state;
  if (current.release === embedded.release) return { ...state, trying: false, cut: 0 };
  const usable = state.before !== null && !state.refused.includes(state.before.release) && !state.canceled.includes(state.before.release);
  const back = told(state, { release: current.release, step: "undone", undoneBy: by, ...(code === undefined ? {} : { code }) });
  return { ...back, current: usable && state.before !== null ? state.before : embedded, before: null, trying: false, cut: 0, refused: named(state.refused, current.release) };
}

// ---- the launcher, with the app closed ----------------------------------------------

/** What opens now. The state is written to the disk before the program starts. `installed` is the version beside the launcher; `cuts`, how many openings of a
 * new version may be cut. With one, nobody watched it: the cut is all there is to know that it fell. */
export function opening(from: DeviceState, installed: Installed, cuts = CUTS_TRYING): DeviceState {
  let state = from;
  if (installed.release !== state.embedded.release) {
    // A new installer ran: its version wins over an older one that came by the network.
    const newer = installed.sequence >= state.current.sequence || state.current.release === state.embedded.release;
    state = { ...state, embedded: installed, before: null };
    if (newer) state = { ...state, current: installed, trying: false, open: false, cut: 0 };
    if (state.next !== null && state.next.sequence <= installed.sequence) state = { ...state, next: null };
  }
  if (state.open) {
    state = { ...state, cut: state.cut + 1 };
    if (state.trying && state.cut >= cuts) state = undo(state, cuts === 1 ? "crashed-opening" : "never-drew");
    else if (!state.trying && state.cut >= CUTS_CONFIRMED && state.current.reversible) state = undo(state, "crashed-after");
  }
  if (state.canceled.includes(state.current.release) && state.current.reversible) state = undo(state, "canceled");
  if (state.next !== null) {
    const { next } = state;
    state = { ...state, next: null };
    if (state.canceled.includes(next.release)) state = told(state, { release: next.release, step: "canceled" });
    else if (!state.refused.includes(next.release)) {
      const before = state.trying || state.current.release === state.embedded.release ? state.before : state.current;
      state = { ...told(state, { release: next.release, step: "opening" }), current: next, before, trying: true, cut: 0 };
    }
  }
  return { ...state, open: true };
}

/** The app ended while the launcher was watching. True means that the launcher opens again, now with the version before. */
export function ended(state: DeviceState, code: number): { state: DeviceState; again: boolean } {
  if (!state.trying || code === 0) return { state: { ...state, open: code === 0 ? false : state.open }, again: false };
  return { state: { ...undo(state, "crashed-opening", code), open: false }, again: true };
}

/** Its program is not where it was, or the system does not open it: an antivirus took it, or the disk lost it. */
export function missing(state: DeviceState, code: number): DeviceState { return { ...undo(state, "missing", code), open: false }; }

/** The app was open for too long without a frame on the screen, and the launcher ended it. */
export function neverDrew(state: DeviceState): DeviceState { return { ...undo(state, "never-drew"), open: false }; }

// ---- the app, open ---------------------------------------------------------------

/** The first frame is on the screen and some seconds passed. */
export function confirm(state: DeviceState): DeviceState {
  return state.trying ? { ...told(state, { release: state.current.release, step: "confirmed" }), trying: false } : state;
}

/** It has been open for long enough: what happens from here on is not of the opening. It is still open: an end without `closed` is one crash, and starts the count again. */
export function settle(state: DeviceState): DeviceState { return state.cut === 0 ? state : { ...state, cut: 0 }; }

export function closed(state: DeviceState): DeviceState { return { ...state, open: false, cut: 0 }; }
/** It was out of sight, where the system ends an app without a word, and came back. */
export function reopened(state: DeviceState): DeviceState { return state.open ? state : { ...state, open: true }; }

/** Whether the device wants a release at all. */
export function wants(state: DeviceState, release: string, sequence: number): boolean {
  if (release === state.current.release || release === state.next?.release || state.refused.includes(release) || state.canceled.includes(release)) return false;
  // It is already on the disk, and the next opening goes back to it.
  if (release === state.before?.release) return false;
  // Who holds an old order cannot take the device back: only who published, by canceling the one in use.
  return sequence > state.current.sequence || (state.current.reversible && state.canceled.includes(state.current.release));
}

export function downloading(state: DeviceState, release: string): DeviceState { return told(state, { release, step: "downloading" }); }

export function ready(state: DeviceState, installed: Installed, bytes: number, whole: boolean): DeviceState {
  return { ...told(state, { release: installed.release, step: "ready", bytes, whole }), next: installed };
}

export function failed(state: DeviceState, release: string, failedAt: FailedAt): DeviceState { return told(state, { release, step: "failed", failedAt }); }

/** The order to cancel, already checked. The device goes back at the next opening; true when the one in use was canceled. */
export function cancel(state: DeviceState, release: string): { state: DeviceState; inUse: boolean } {
  if (state.canceled.includes(release)) return { state, inUse: state.current.release === release };
  let after: DeviceState = { ...state, canceled: named(state.canceled, release) };
  if (after.next?.release === release) after = { ...told(after, { release, step: "canceled" }), next: null };
  return { state: after, inUse: after.current.release === release };
}

export function health(state: DeviceState, of: Omit<HealthEvent, "kind" | "order" | "release">): DeviceState {
  const order = state.order + 1;
  return { ...state, order, events: kept(state.events, { kind: "health", order, release: state.current.release, ...of }) };
}

/** The server heard up to `last`. When it knows more than this device ever said, the state was lost: what waits is new, and gets new orders. */
export function heard(state: DeviceState, last: number): DeviceState {
  if (last > state.order) return { ...state, order: last + state.events.length, events: state.events.map((event, at): DeviceEvent => ({ ...event, order: last + at + 1 })) };
  return { ...state, events: state.events.filter((event) => event.order > last) };
}

/** The folders that no longer serve, among those on the disk. */
export function unused(state: DeviceState, folders: readonly string[]): string[] {
  const used = [state.current, state.before, state.next].map((one) => one?.folder ?? "");
  return folders.filter((folder) => !used.includes(folder));
}
