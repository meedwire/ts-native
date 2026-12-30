// What the system calls with the messages of a component of the system, before the component. Where the page has something over it, the
// mouse is for the window of the page.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { WINDOW_TAKER } from "./window-proc.ts";

"use raw";

const childUser = foreign.lib("user32");
const childOwn = childUser.fn<(window: usize, what: i32) => usize>("GetWindowLongPtrW");
const childParent = childUser.fn<(window: usize) => usize>("GetParent");
const childNext = childUser.fn<(before: usize, window: usize, message: u32, wide: usize, long: usize) => usize>("CallWindowProcW");
const childSend = childUser.fn<(window: usize, message: u32, wide: usize, long: usize) => usize>("SendMessageW");
const childTake = foreign.indirect<(window: usize, message: u32, wide: u32, long: u32, at: ptr) => i32>();

/** Of the app, not of the system: whether the page has something at a point of the screen. Answered as in `WINDOW_TAKER`. */
export const CHILD_COVERED = 0x8001;
const HIT = 0x84, WHEEL = 0x20a;

export function ntuiChildProc(window: usize, message: u32, wide: usize, long: usize): usize {
  const parent = childParent(window);
  if (message === HIT) {
    const taker = childOwn(parent, WINDOW_TAKER);
    // HTTRANSPARENT: the window below it is asked.
    if (taker !== 0 && childTake(taker, parent, CHILD_COVERED, 0, long, 0) === 2) return 0xffffffff;
  }
  // The page scrolls, also with the mouse on a component.
  if (message === WHEEL) return childSend(parent, message, wide, long);
  return childNext(childOwn(window, WINDOW_TAKER), window, message, wide, long);
}
abi.c(ntuiChildProc);
