// What the system calls with each message of the window. The words of a message may be anything, more than a number of the app can hold:
// here they are only words, and the app gets the 32 bits it knows how to read.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";

"use raw";

const procUser = foreign.lib("user32");
const procDefault = procUser.fn<(window: usize, message: u32, wide: usize, long: usize) => usize>("DefWindowProcW");
const procOwn = procUser.fn<(window: usize, what: i32) => usize>("GetWindowLongPtrW");
const procTake = foreign.indirect<(window: usize, message: u32, wide: u32, long: u32, at: ptr) => i32>();

/**
 * GWLP_USERDATA: the function of the app that takes the messages. It answers 0 for one that is for the
 * system, and one more than what the system is told for the others.
 */
export const WINDOW_TAKER = -21;

export function ntuiWindowProc(window: usize, message: u32, wide: usize, long: usize): usize {
  const taker = procOwn(window, WINDOW_TAKER);
  if (taker !== 0) {
    const answer = procTake(taker, window, message, wide, long, long);
    if (answer !== 0) return answer - 1;
  }
  return procDefault(window, message, wide, long);
}
abi.c(ntuiWindowProc);
