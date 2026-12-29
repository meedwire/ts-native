/** Whether a file descriptor is a terminal. */
import { foreign } from "native:ffi";
import type { i32 } from "native:ffi";

const __ntsc_util_isatty = foreign.lib("c").fn<(fd: i32) => i32>("isatty");

export function __ntsc_util_is_terminal(fd: number): boolean {
  return __ntsc_util_isatty(fd) !== 0;
}

/** Every console of Windows 10 has colors, whatever TERM says. */
export const __NTSC_UTIL_TERMINAL_HAS_COLORS = true;
