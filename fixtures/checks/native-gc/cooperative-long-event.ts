// An app collects between two events. A single event that goes on making objects must not keep them all until it ends.
import "native:string";
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { usize } from "native:ffi";

const library = foreign.lib("c");
const cooperative = library.fn<(enabled: usize) => usize>("ntsc_gc_set_cooperative");
const liveBytes = library.fn<() => usize>("ntsc_gc_live_bytes");
const step = library.fn<(work: usize) => usize>("ntsc_gc_step");
const request = library.fn<() => usize>("ntsc_gc_request");

interface Row { id: number; name: string; tags: string[]; }

function longEvent(seed: number): string {
  const kept: Row[] = [];
  let peak = 0, wrong = 0;
  for (let at = 0; at < 2000000; at++) {
    const row: Row = { id: at, name: "row " + seed + ":" + at, tags: ["a" + at] };
    if (at % 5000 === 0) {
      kept.push(row);
      peak = Math.max(peak, liveBytes());
    }
  }
  for (const row of kept) if (row.name !== "row " + seed + ":" + row.id || row.tags[0] !== "a" + row.id) wrong++;
  return `kept ${kept.length} wrong ${wrong} bounded ${peak < 200 * 1024 * 1024}`;
}
console.log("cooperative", cooperative(1));
console.log(longEvent(1));
// The same with a collection halfway: its mark is done, its sweep is not.
request();
step(1);
console.log(longEvent(2));
console.log("NATIVE_GC_COOPERATIVE_LONG_EVENT_DONE");
