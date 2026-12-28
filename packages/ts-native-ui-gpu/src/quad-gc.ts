// When the garbage of a page is collected. A page whose tables are outside the heap leaves little of it, so it is taken when nothing moves,
// and the memory it was in goes back to the system. A frame only does it when there is so much that waiting costs more.
import { foreign } from "native:ffi";
import type { usize } from "native:ffi";

const quadGcLibrary = foreign.lib("c");
const quadGcCooperative = quadGcLibrary.fn<(enabled: usize) => usize>("ntsc_gc_set_cooperative");
const quadGcLive = quadGcLibrary.fn<() => usize>("ntsc_gc_live_bytes");
const quadGcPhase = quadGcLibrary.fn<() => usize>("ntsc_gc_phase");
const quadGcRequest = quadGcLibrary.fn<() => usize>("ntsc_gc_request");
const quadGcStep = quadGcLibrary.fn<(work: usize) => usize>("ntsc_gc_step");
const quadGcStepStill = quadGcLibrary.fn<(work: usize, entries: usize) => usize>("ntsc_gc_step_still");
const quadGcTrim = quadGcLibrary.fn<() => usize>("ntsc_gc_trim");

// What was allocated since the last collection for it to be worth one: with nothing moving for a while, between two moves, and in the
// middle of a frame.
const REST_BYTES = 1 << 20, PAUSE_BYTES = 2 << 20, FRAME_BYTES = 16 << 20;
// While a collection goes on, each this many bytes that the page makes owe one object more than its step. A frame pays at most this many of
// what is owed: a few ms on a cheap PC.
const OWED_BYTES = 8, OWED_MOST = 1 << 19;
// Objects in a step: about 1 ms on a cheap phone. What is allocated while a collection is halfway cannot use the room it frees.
const STEP = 16384;
// `ntsc_gc_phase`: the mark is still to start, or halfway.
const PHASE_ASKED = 1, PHASE_MARK = 5;
// ENTRIES of a call before which the program ran on its own.
export const PAGE_RAN = 1 << 30;
let quadGcReady = false, quadGcAfter = 0, quadGcSeen = 0, quadGcOwed = 0;

// After a frame is with the GPU.
export function collectAfterFrame(): void {
  if (!quadGcReady) quadGcReady = quadGcCooperative(1) === 1;
  // One that already took some goes on whatever is live now: until it ends nothing it frees is used again. Its mark waits for a moment
  // with nothing moving, where it goes in pieces: here it would be read whole.
  const phase = quadGcPhase();
  const live = quadGcLive();
  if (phase === 0 || phase === PHASE_ASKED || phase === PHASE_MARK) {
    if (live - quadGcAfter < Math.max(FRAME_BYTES, quadGcAfter / 2)) return;
    quadGcRequest();
    quadGcOwed = 0;
  } else quadGcOwed += Math.max(0, live - quadGcSeen) / OWED_BYTES;
  // Until it ends, everything new takes memory of its own: it goes as fast as the page makes things.
  const paid = Math.min(OWED_MOST, Math.floor(quadGcOwed)), ended = quadGcStep(STEP + paid) === 2;
  quadGcOwed -= paid;
  quadGcSeen = quadGcLive();
  if (ended) quadGcAfter = quadGcSeen;
}
// When there is no next frame, RESTED when there was none for a while. Returns whether there is more to do: it is called again, and what
// the person does goes first. ENTRIES: how many times the program was entered for this call, or PAGE_RAN. If anything else ran since the
// last piece, the mark starts again.
export function collectWhenStill(rested: boolean, entries: number): boolean {
  if (quadGcPhase() === 0) {
    if (quadGcLive() - quadGcAfter < (rested ? REST_BYTES : PAUSE_BYTES)) {
      if (rested) quadGcTrim();
      return false;
    }
    quadGcRequest();
  }
  if (quadGcStepStill(STEP, entries) === 1) return true;
  quadGcAfter = quadGcSeen = quadGcLive();
  if (rested) quadGcTrim();
  return false;
}
