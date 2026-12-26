// The thread that sleeps until a timer of the app is due and then asks the window for a frame, where the timer runs. It makes no value:
// it would race the collector.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";

"use raw";

const timerKernel = foreign.lib("kernel32");
const timerTaken = timerKernel.fn<(event: ptr, ms: u32) => u32>("WaitForSingleObject");
const timerPost = foreign.lib("user32").fn<(window: ptr, message: u32, wide: usize, long: usize) => i32>("PostMessageW");
const timerDue = foreign.indirect<() => i32>();

// What it is given: the function that waits, the window, and the event that says that a frame ran.
export const TIMER_WAIT = 0, TIMER_WINDOW = 8, TIMER_TAKEN = 16, TIMER_JOB = 24;
/** WM_APP */
export const TIMER_MESSAGE = 0x8000;

export function ntuiTimerThread(job: usize): usize {
  while (timerDue(mem.readUsize(job, TIMER_WAIT)) > 0) {
    timerPost(mem.readUsize(job, TIMER_WINDOW), TIMER_MESSAGE, 0, 0);
    timerTaken(mem.readUsize(job, TIMER_TAKEN), 0xffffffff);
  }
  return 0;
}
abi.c(ntuiTimerThread);
