// Windows: QueryPerformanceCounter, in microseconds.
import { foreign } from "native:ffi";
import type { i32, ptr } from "native:ffi";
import { mem } from "native:mem";
import { win32PagesAlloc } from "@meedwire/native-win32/memory";

const toolClockKernel = foreign.lib("kernel32");
const toolQueryCounter = toolClockKernel.fn<(out: ptr) => i32>("QueryPerformanceCounter");
const toolQueryFrequency = toolClockKernel.fn<(out: ptr) => i32>("QueryPerformanceFrequency");

// A monotonic clock in microseconds (QueryPerformanceCounter).
let toolClockCell = 0;
let toolClockPerMicro = 0;
export function toolNowMicros(): number {
  if (toolClockCell === 0) {
    toolClockCell = win32PagesAlloc(4096);
    toolQueryFrequency(toolClockCell);
    toolClockPerMicro = mem.readUsize(toolClockCell, 0) / 1000000;
  }
  toolQueryCounter(toolClockCell + 8);
  return mem.readUsize(toolClockCell, 8) / toolClockPerMicro;
}
