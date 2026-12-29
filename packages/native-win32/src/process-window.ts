// The window of a program, also while another one is in front: `GetActiveWindow` only knows the one with the focus.
import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { mem } from "native:mem";
import { withMemory } from "./text.ts";

const user = foreign.lib("user32");
const topWindow = user.fn<(of: ptr) => ptr>("GetTopWindow");
const nextWindow = user.fn<(window: ptr, which: u32) => ptr>("GetWindow");
const processOf = user.fn<(window: ptr, process: ptr) => u32>("GetWindowThreadProcessId");
const isVisible = user.fn<(window: ptr) => i32>("IsWindowVisible");

const NEXT = 2;

/** The visible window of the process nearest to the front; 0 when it has none. */
export function win32WindowOf(process: number): number {
  return withMemory(4, (at: number): number => {
    for (let window = mem.addr(topWindow(0)); window !== 0; window = mem.addr(nextWindow(window, NEXT))) {
      processOf(window, at);
      if (mem.readU32(at) === process && isVisible(window) !== 0) return window;
    }
    return 0;
  });
}
