// How long the thread of the page is busy at a time: a frame with the timers before it, or a click or key with its handlers. While it is busy nothing moves.
// Two readings of the clock and no object for each, so an app that is with its users can keep it on.
import { performance } from "native:performance";

/** What `takeWork` gives: since it was last called. */
export interface UIWork {
  frames: number;
  /** Frames of more than 34 ms: the person sees the page jump. */
  slow: number;
  /** Frames, clicks and keys of more than 250 ms: the page stops. */
  stuck: number;
  /** The longest one, in milliseconds. */
  longest: number;
}

const SLOW = 34, STUCK = 250;
let since = 0, frames = 0, slow = 0, stuck = 0, longest = 0, framesTaken = 0, stuckTaken = 0;
let least = Infinity, stalled: ((ms: number) => void) | undefined = undefined;

export function takeWork(): UIWork {
  const work: UIWork = { frames: frames - framesTaken, slow, stuck: stuck - stuckTaken, longest };
  framesTaken = frames;
  stuckTaken = stuck;
  slow = longest = 0;
  return work;
}
/** Since the app opened, whoever else is reading. No frame yet: there is nothing on the screen. */
export function workSoFar(): { frames: number; stuck: number } { return { frames, stuck }; }
/** Hears, once it ended, each piece of work of at least `ms`. One listener: the last. */
export function onStall(ms: number, listener: (ms: number) => void): void {
  least = ms;
  stalled = listener;
}

/** For the program: around what the system calls. */
export function workStarts(): void { since = performance.now(); }
export function workEnds(frame: boolean): void {
  const took = performance.now() - since;
  if (frame) {
    frames += 1;
    if (took > SLOW) slow += 1;
  }
  if (took > STUCK) stuck += 1;
  if (took > longest) longest = took;
  if (took >= least && stalled !== undefined) stalled(took);
}
