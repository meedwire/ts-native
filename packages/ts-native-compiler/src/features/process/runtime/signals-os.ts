/** What `signals.ts` needs of Linux. */
import { foreign } from "native:ffi";
import type { ptr } from "native:ffi";

"use raw";

const signalErrno = foreign.lib("c").fn<() => ptr>("__errno_location");

/** O_NONBLOCK. */
export const SIGNAL_PIPE_NO_WAIT = 2048;

/** Where the errno of the thread that calls is. */
export function signalErrnoPlace(): ptr {
  return signalErrno();
}
