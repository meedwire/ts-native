/**
 * Pages of the system for bytes on their way to a string or to the network.
 * The ordinary modules call these through the C ABI: a direct call to a
 * "use raw" function would not convert its numbers.
 */
import { abi, foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { timerPageAlloc, timerPageFree } from "../../timers/runtime/pages.ts";

"use raw";

const webClock = foreign.lib("c").fn<(clock: i32, to: ptr) => i32>("clock_gettime");

function ntsc_web_page_new(bytes: usize): ptr {
  return timerPageAlloc(bytes);
}
abi.c(ntsc_web_page_new);

function ntsc_web_page_free(address: ptr, bytes: usize): void {
  timerPageFree(address, bytes);
}
abi.c(ntsc_web_page_free);

/** Milliseconds since 1970. */
function ntsc_web_now(): usize {
  const time = timerPageAlloc(16);
  if (time === 0) return 0;
  webClock(0, time);
  const now = mem.readUsize(time, 0) * 1000 + mem.readUsize(time, 8) / 1000000;
  timerPageFree(time, 16);
  return now;
}
abi.c(ntsc_web_now);
