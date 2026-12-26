/**
 * queueMicrotask(callback), the global of Node's lib/internal/process/task_queues.js:
 * the callback goes to the microtask queue of the async runtime (with promise
 * reactions, after the current synchronous code). Woven only into programs that
 * call queueMicrotask, so the error message's native:errors stays out of the
 * other async programs.
 */
import { __ntsc_errors_received } from "native:errors";
import { __ntsc_async_enqueue_callback } from "./index.ts";

function __ntsc_microtask_set_code(target: Record<string, unknown>, code: string): void {
  target.code = code;
}

export function __ntsc_queue_microtask(callback?: unknown): void {
  if (typeof callback !== "function") {
    const error = new TypeError("The \"callback\" argument must be of type function. Received " + __ntsc_errors_received(callback));
    __ntsc_microtask_set_code(error as unknown as Record<string, unknown>, "ERR_INVALID_ARG_TYPE");
    throw error;
  }
  __ntsc_async_enqueue_callback(callback as () => void);
}
