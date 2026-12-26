/**
 * The objects that no scope owns: stored in a field, a list or a module, captured or returned. The collector watches
 * them, and the reference of each one that died is given back here, outside of the collection.
 */
import { foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import "./host.ts";

const collector = foreign.lib("c");
const watch = collector.fn<(object: ptr) => usize>("ntsc_gc_watch");
const watchCount = collector.fn<() => usize>("ntsc_gc_watch_count");
const takeDead = collector.fn<() => ptr>("ntsc_gc_watch_take");
const request = collector.fn<() => usize>("ntsc_gc_request");
const pending = collector.fn<() => usize>("ntsc_gc_pending");
const collect = collector.fn<() => usize>("ntsc_gc_collect");

// The heap grows little for each object of the system, however much it holds outside, and Android ends a program with
// 51,200 references. So their count asks for a collection too: a request that a host may serve between two frames, and
// the collection itself when twice as many came and nobody served it.
const FIRST_LIMIT = 4096;
const LAST_LIMIT = 20000;
let limit = FIRST_LIMIT;
let asked = false;

function giveBackDead(giveBack: (reference: ptr) => void): void {
  for (let reference = takeDead(); mem.addr(reference) !== 0; reference = takeDead()) giveBack(reference);
}
function measure(giveBack: (reference: ptr) => void): void {
  giveBackDead(giveBack);
  asked = false;
  limit = Math.min(LAST_LIMIT, Math.max(FIRST_LIMIT, watchCount() * 2));
}

// The compiler writes the call. `object` is the NativeObject itself, which goes to the collector as the address it has.
export function __ntsc_native_object_keep(object: ptr | null | undefined, counted: (object: ptr) => ptr | null, giveBack: (reference: ptr) => void): ptr | null | undefined {
  if (object === null || object === undefined) return object;
  const reference = counted(object);
  if (reference === null) return object;
  giveBackDead(giveBack);
  const place = watch(object);
  if (place !== 0) mem.writePtr(place, 0, reference);
  const live = watchCount();
  if (live < limit) return object;
  if (!asked) {
    asked = true;
    request();
  } else if (pending() === 0) measure(giveBack);
  else if (live >= limit * 2) {
    collect();
    measure(giveBack);
  }
  return object;
}
