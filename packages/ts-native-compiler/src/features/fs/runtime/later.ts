/** The callback forms of the files beside this one: the call runs now, and the callback gets the answer on a later turn, as from libuv's threads. */
import { __ntsc_process_set_immediate } from "native:process";
import { __ntsc_fs_type_error } from "./index.ts";
import { __ntsc_errors_received } from "native:errors";

/** The one of `options` and `callback` that is the callback; a call without one throws. */
export function __ntsc_fs_callback<T>(options: unknown, callback: T | undefined): T {
  if (typeof callback === "function") return callback;
  throw __ntsc_fs_type_error("ERR_INVALID_ARG_TYPE", "The \"cb\" argument must be of type function. Received " + __ntsc_errors_received(callback === undefined ? options : callback));
}

/** What the system says goes to `failed`; a wrong argument throws from the call itself. */
export function __ntsc_fs_later(call: () => () => void, failed: (error: Error) => void): void {
  let answer: () => void;
  try {
    answer = call();
  } catch (error) {
    if (!(error instanceof Error) || error instanceof TypeError || error instanceof RangeError) throw error;
    const failure = error;
    __ntsc_process_set_immediate((): void => { failed(failure); }, []);
    return;
  }
  __ntsc_process_set_immediate(answer, []);
}
