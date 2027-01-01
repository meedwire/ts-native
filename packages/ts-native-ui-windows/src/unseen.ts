// The app that the system opened for work with no window: only its timers run, on this thread, until what it came for ends the process.
import { foreign } from "native:ffi";
import type { i32, ptr, utf8 } from "native:ffi";
import { mem } from "native:mem";

const unseenKernel = foreign.lib("kernel32");
const unseenProgram = unseenKernel.fn<(name: ptr) => ptr>("GetModuleHandleW");
const unseenSymbol = unseenKernel.fn<(module: ptr, name: utf8) => ptr>("GetProcAddress");
const unseenDue = foreign.indirect<() => i32>();

export function runUnseen(tick: () => void): void {
  // The first turn is of what the modules left.
  tick();
  const wait = mem.addr(unseenSymbol(unseenProgram(0), "ntsc_timer_wait_ready_host"));
  if (wait === 0) return;
  while (unseenDue(wait) > 0) tick();
}
