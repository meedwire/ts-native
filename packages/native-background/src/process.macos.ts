// The end of the process, and the word of launchd that it is near.
import { abi, foreign } from "native:ffi";
import type { i32, isize, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { setTimeout } from "native:timers";
import { reachesOut } from "./online-posix.ts";

const system = foreign.lib("c");
const exit = system.fn<(code: i32) => void>("exit");
const ignore = system.fn<(signal: i32, how: usize) => usize>("signal");
const source = system.fn<(kind: ptr, handle: usize, mask: usize, queue: ptr) => ptr>("dispatch_source_create");
const hears = system.fn<(source: ptr, run: ptr) => void>("dispatch_source_set_event_handler_f");
const resume = system.fn<(source: ptr) => void>("dispatch_resume");
const symbol = system.fn<(from: isize, name: utf8) => ptr>("dlsym");

const TERM = 15, IGNORED = 1, EVERYWHERE = -2, INET6 = 30;

let leaving: (() => void) | undefined;
// In a turn of the program: out of one, the promises that end with this would wait for the next timer.
function native_background_leaving(): void { if (leaving !== undefined) setTimeout(leaving, 0); }
abi.c(native_background_leaving);

/** Runs `run`, on the main thread, when the system asks the process to end. It has then some seconds. */
export function onLeave(run: () => void): void {
  leaving = run;
  // Without this the signal ends the process before the source hears it.
  ignore(TERM, IGNORED);
  const ends = source(symbol(EVERYWHERE, "_dispatch_source_type_signal"), TERM, 0, symbol(EVERYWHERE, "_dispatch_main_q"));
  if (mem.addr(ends) === 0) throw new Error("native-background: macOS does not say when it ends the program");
  hears(ends, foreign.addressOf(native_background_leaving));
  resume(ends);
}
export function leave(): void { exit(0); }
export function isOnline(): boolean { return reachesOut(INET6, true); }
