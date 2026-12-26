// A mark in pieces: it goes on while only the collector runs and starts again when the program was entered in the middle. The host is the test
// (gc.test.ts), so every piece comes from the outside.
import { abi, foreign, type i32, type usize } from "native:ffi";

const gc = foreign.lib("c");
const gcSetCooperative = gc.fn<(enabled: usize) => usize>("ntsc_gc_set_cooperative");
const gcRequest = gc.fn<() => usize>("ntsc_gc_request");
const gcPhase = gc.fn<() => usize>("ntsc_gc_phase");
const gcStepStill = gc.fn<(maxWork: usize, entries: usize) => usize>("ntsc_gc_step_still");
const gcMarked = gc.fn<() => usize>("ntsc_gc_last_marked_allocations");
const gcDead = gc.fn<() => usize>("ntsc_gc_last_dead_headers");

type Link = { value: number; next: Link | null };
type Holder = { held: Link | null };

const LENGTH = 200000;
let chain: Link | null = null;
for (let i = 0; i < LENGTH; i += 1) chain = { value: i, next: chain };
// Read before and after the chain: the reference that moves goes from one to the other.
const before: Holder = { held: null };
const holders: Holder[] = [before, { held: { value: 7, next: null } }];
let garbage: Link | null = null;
for (let i = 0; i < 5000; i += 1) garbage = { value: i, next: null };

function still_begin(): i32 {
  garbage = null;
  gcSetCooperative(1);
  gcRequest();
  return gcPhase();
}
function still_step(work: i32): i32 { return gcStepStill(work, 1); }
function still_phase(): i32 { return gcPhase(); }
function still_marked(): i32 { return gcMarked(); }
function still_dead(): i32 { return gcDead(); }
// What a touch would do: it takes the end of the chain off and keeps it where the mark may have read already.
function still_touch(): i32 {
  let last = chain;
  while (last !== null && last.next !== null && last.next.next !== null) last = last.next;
  if (last === null) return 0;
  before.held = last.next;
  last.next = null;
  return 1;
}
function still_check(): i32 {
  let count = 0, sum = 0;
  for (let link = chain; link !== null; link = link.next) { count += 1; sum += link.value; }
  const moved = before.held, other = holders[1]?.held;
  if (count !== LENGTH - 1 || sum !== (LENGTH * (LENGTH - 1)) / 2) return 1;
  if (moved === null || moved.value !== 0 || moved.next !== null) return 2;
  return other?.value === 7 ? 0 : 3;
}
abi.c(still_begin);
abi.c(still_step);
abi.c(still_phase);
abi.c(still_marked);
abi.c(still_dead);
abi.c(still_touch);
abi.c(still_check);
