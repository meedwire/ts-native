/** What `signals.ts` needs of macOS. */
import { foreign } from "native:ffi";
import type { ptr } from "native:ffi";

"use raw";

const signalErrno = foreign.lib("c").fn<() => ptr>("___error");

/** O_NONBLOCK. */
export const SIGNAL_PIPE_NO_WAIT = 4;

/** Where the errno of the thread that calls is. */
export function signalErrnoPlace(): ptr {
  return signalErrno();
}
