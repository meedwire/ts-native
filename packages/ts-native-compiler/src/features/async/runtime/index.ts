/**
 * native:async scheduler — the microtask queue behind the coroutine transform
 * (`optimizer/lower-async-pass.ts`). Woven only into programs that declare an
 * async function; nothing here runs unless such a function does.
 *
 * A task is an AsyncFrame: [0] state, [1] flags (0 pending, 1 done, 2 error),
 * [2] result (of a failed one, where it failed), [3] error, [4] waiters, [5] step function, [6] handled. Every
 * continuation runs from the queue, never inline, which is what gives the
 * JavaScript order: an async function runs synchronously up to its first await,
 * and the code after an await runs after the current synchronous code.
 */
import { abi } from "native:ffi";
import {
  __ntsc_array_push_native,
  __ntsc_async_alloc_frame,
  __ntsc_async_is_task,
  __ntsc_frame_load,
  __ntsc_frame_store,
  __ntsc_json_plain_get_property_api,
} from "native:ts";

type StepFunction = (frame: unknown, value: unknown, isError: number) => void;

// Frame slot indices are literals in the calls below: the frame intrinsics take
// a constant slot (1 flags, 2 result, 3 error, 4 waiters, 5 step, 6 handled).
const PENDING = 0;
const DONE = 1;
const FAILED = 2;
// A waiter either resumes its own step function or adopts the settled value
// (an async function that returned a task settles with that task's outcome).
const MODE_RESUME = 0;
const MODE_ADOPT = 1;

// Lazily allocated: module init runs from `.init_array` on shared builds, where
// the allocator is not serviceable yet (see the timers runtime).
// Four places for each continuation: the frame; the value to go on with or, for a failure, the task that failed, which knows its error and where it
// happened; 1 for a failure; and the mode.
let __ntsc_async_queue!: unknown[];
let __ntsc_async_queue_head = 0;
let __ntsc_async_queue_ready = false;
// Failed tasks that nobody was waiting for when they failed. The next look at them is at the end of the queue.
let __ntsc_async_rejected!: unknown[];
let __ntsc_async_rejected_head = 0;
let __ntsc_async_rejected_ready = false;
// The error that is going up now, and where it began. An error that goes up from one async function to the next keeps its first place.
let __ntsc_async_last_error: unknown = undefined;
let __ntsc_async_last_place = "";
let __ntsc_async_uncaught_place = "";

function __ntsc_async_ensure_queue(): void {
  if (__ntsc_async_queue_ready) return;
  __ntsc_async_queue = [];
  __ntsc_async_queue_head = 0;
  __ntsc_async_queue_ready = true;
}

function __ntsc_async_enqueue(frame: unknown, value: unknown, isError: number, mode: number): void {
  __ntsc_async_ensure_queue();
  const queue = __ntsc_async_queue;
  __ntsc_array_push_native(queue, frame);
  __ntsc_array_push_native(queue, value);
  __ntsc_array_push_native(queue, isError);
  __ntsc_array_push_native(queue, mode);
}

function __ntsc_async_settle(frame: unknown, value: unknown, isError: number, place: string): void {
  if (__ntsc_frame_load(frame, 1) !== PENDING) return;
  if (isError !== 0) {
    __ntsc_frame_store(frame, 2, place);
    __ntsc_frame_store(frame, 3, value);
    __ntsc_frame_store(frame, 1, FAILED);
  } else {
    __ntsc_frame_store(frame, 2, value);
    __ntsc_frame_store(frame, 1, DONE);
  }
  const waiting = __ntsc_frame_load(frame, 4);
  __ntsc_frame_store(frame, 4, null);
  if (waiting !== null) {
    const outcome = isError !== 0 ? frame : value;
    if (__ntsc_async_is_task(waiting)) {
      __ntsc_async_enqueue(waiting, outcome, isError, MODE_RESUME);
      return;
    }
    const waiters = waiting as unknown[];
    let index = 0;
    while (index < waiters.length) {
      __ntsc_async_enqueue(waiters[index], outcome, isError, waiters[index + 1] as number);
      index += 2;
    }
    return;
  }
  if (isError !== 0 && __ntsc_frame_load(frame, 6) !== 1) {
    if (!__ntsc_async_rejected_ready) {
      __ntsc_async_rejected = [];
      __ntsc_async_rejected_head = 0;
      __ntsc_async_rejected_ready = true;
    }
    __ntsc_array_push_native(__ntsc_async_rejected, frame);
  }
}

function __ntsc_async_subscribe(operand: unknown, frame: unknown, mode: number): void {
  if (!__ntsc_async_is_task(operand)) {
    if (!__ntsc_async_has_then(operand)) {
      __ntsc_async_enqueue(frame, operand, 0, mode);
      return;
    }
    const task = __ntsc_promise_task(null);
    __ntsc_async_follow(task, operand);
    operand = task;
  }
  __ntsc_frame_store(operand, 6, 1);
  const flags = __ntsc_frame_load(operand, 1);
  if (flags === DONE) {
    __ntsc_async_enqueue(frame, __ntsc_frame_load(operand, 2), 0, mode);
    return;
  }
  if (flags === FAILED) {
    __ntsc_async_enqueue(frame, operand, 1, mode);
    return;
  }
  // One that resumes is kept by itself, as almost every promise has; the list is for the others.
  const waiting = __ntsc_frame_load(operand, 4);
  if (waiting === null && mode === MODE_RESUME) {
    __ntsc_frame_store(operand, 4, frame);
    return;
  }
  const waiters: unknown[] = waiting === null ? [] : __ntsc_async_is_task(waiting) ? [waiting, MODE_RESUME] : waiting as unknown[];
  __ntsc_frame_store(operand, 4, waiters);
  __ntsc_array_push_native(waiters, frame);
  __ntsc_array_push_native(waiters, mode);
}

/** `await operand` inside `frame`: resumes the frame's step function from the queue. */
export function __ntsc_async_await(operand: unknown, frame: unknown): void {
  __ntsc_async_subscribe(operand, frame, MODE_RESUME);
}

/** `return value` from an async function; a returned task is adopted. */
export function __ntsc_async_resolve(frame: unknown, value: unknown): void {
  if (__ntsc_async_is_task(value)) {
    if (value === frame) {
      __ntsc_async_settle(frame, new Error("Chaining cycle detected for promise"), 1, "");
      return;
    }
    __ntsc_async_subscribe(value, frame, MODE_ADOPT);
    return;
  }
  if (__ntsc_async_has_then(value)) __ntsc_async_follow(frame, value);
  else __ntsc_async_settle(frame, value, 0, "");
}

interface Thenable {
  readonly then?: unknown;
}

/** Whether a value that is not a promise has a `then`. A weak hook: only a program that writes a `then` asks (`fillThenHook`). */
function __ntsc_async_has_then(_value: unknown): boolean {
  return false;
}

export function __ntsc_async_ask_then(value: unknown): boolean {
  return typeof value === "object" && value !== null && typeof (value as Thenable).then === "function";
}

/** The task gets what the `then` of the object gives it, from the queue. Only its first answer counts. */
function __ntsc_async_follow(task: unknown, value: unknown): void {
  __ntsc_async_enqueue_callback((): void => {
    let settled = false;
    try {
      (value as { then(resolve: (value?: unknown) => void, reject: (reason?: unknown) => void): unknown }).then((result?: unknown): void => {
        if (settled) return;
        settled = true;
        __ntsc_async_resolve(task, result);
      }, (reason?: unknown): void => {
        if (settled) return;
        settled = true;
        __ntsc_async_reject(task, reason);
      });
    } catch (error) {
      if (!settled) __ntsc_async_reject(task, error);
      settled = true;
    }
  });
}

/** An exception that left an async function's body. `place` is where that function is written ("src/api.ts:12"; "" = a runtime's). */
export function __ntsc_async_reject(frame: unknown, error: unknown, place: string = ""): void {
  // Two equal texts are not the same error; two equal objects are.
  if (__ntsc_async_last_place === "" || typeof error !== "object" || error !== __ntsc_async_last_error) {
    __ntsc_async_last_error = error;
    __ntsc_async_last_place = place;
  }
  __ntsc_async_settle(frame, error, 1, __ntsc_async_last_place);
}

/** A plain callback on the microtask queue (queueMicrotask): it runs after the current synchronous code. */
export function __ntsc_async_enqueue_callback(callback: () => void): void {
  const task = __ntsc_promise_task((): void => {
    callback();
  });
  __ntsc_async_enqueue(task, undefined, 0, MODE_RESUME);
}

/** What already ran leaves the queue: a loop of awaits that waits for nothing from outside never empties it. */
function __ntsc_async_drop_ran(): void {
  const queue = __ntsc_async_queue, from = __ntsc_async_queue_head, left = queue.length - from;
  for (let index = 0; index < left; index++) queue[index] = queue[from + index];
  queue.length = left;
  __ntsc_async_queue_head = 0;
}

/** Runs every queued continuation, including the ones they queue. */
export function __ntsc_async_run_queue(): void {
  if (!__ntsc_async_queue_ready) return;
  while (__ntsc_async_queue_head < __ntsc_async_queue.length) {
    if (__ntsc_async_queue_head >= 4096 && __ntsc_async_queue_head * 8 >= __ntsc_async_queue.length * 7) __ntsc_async_drop_ran();
    const queue = __ntsc_async_queue, index = __ntsc_async_queue_head, frame = queue[index], isError = queue[index + 2] as number, mode = queue[index + 3];
    let value = queue[index + 1];
    __ntsc_async_queue_head = index + 4;
    if (isError !== 0) {
      const failed = value;
      value = __ntsc_frame_load(failed, 3);
      __ntsc_async_last_error = value;
      __ntsc_async_last_place = __ntsc_frame_load(failed, 2) as string;
    }
    if (mode === MODE_ADOPT) {
      if (isError !== 0) __ntsc_async_reject(frame, value);
      else __ntsc_async_settle(frame, value, 0, "");
    } else {
      const step = __ntsc_frame_load(frame, 5) as StepFunction;
      step(frame, value, isError);
    }
  }
  __ntsc_async_queue_ready = false;
}

/**
 * A promise failed and nobody handled it. A weak hook: native:process gives it a body ('uncaughtException', else stderr and exit code 1), and so
 * does a host that registered a function for it (`registerHostJobsFunction`), which goes on. With neither, it ends the program like any exception
 * that nothing caught.
 */
function __ntsc_async_unhandled(error: unknown, place: string, _promise: unknown): void {
  __ntsc_async_uncaught_place = place;
  throw error;
}

/** The line that the runtime core's trap writes under the error, "" when it was not a promise's. */
@abi("value")
function ntsc_async_uncaught_place_runtime(): string {
  const place = __ntsc_async_uncaught_place;
  if (place === "") return "";
  return "    in a promise that nothing handled, at " + place + "\n";
}

/** Tells the rejections that nobody handled while the queue ran, as Node does after each turn. 1 when there was one. */
export function __ntsc_async_tell_rejected(): number {
  __ntsc_async_last_error = undefined;
  __ntsc_async_last_place = "";
  if (!__ntsc_async_rejected_ready) return 0;
  let told = 0;
  while (__ntsc_async_rejected_head < __ntsc_async_rejected.length) {
    const index = __ntsc_async_rejected_head;
    // First: the one who is told may throw, and the others are still to be told.
    __ntsc_async_rejected_head = index + 1;
    const frame = __ntsc_async_rejected[index];
    if (__ntsc_frame_load(frame, 6) === 1) continue;
    __ntsc_frame_store(frame, 6, 1);
    told = 1;
    __ntsc_async_unhandled(__ntsc_frame_load(frame, 3), __ntsc_frame_load(frame, 2) as string, frame);
  }
  __ntsc_async_rejected_ready = false;
  return told;
}

/** Runs the queue until it is empty and nothing that failed in it is left to tell. */
export function __ntsc_async_drain(): void {
  __ntsc_async_run_queue();
  while (__ntsc_async_tell_rejected() !== 0) __ntsc_async_run_queue();
}

/** Program end. */
export function __ntsc_async_finish(): void {
  __ntsc_async_drain();
}

// ---------------------------------------------------------------------------
// The Promise object API (`new Promise`, `then`/`catch`/`finally`, the
// statics). A promise is a task like an async function's, with no coroutine:
// `then` subscribes a new task whose step function runs the handler from the
// queue, so handlers run after the current synchronous code, in order.
// ---------------------------------------------------------------------------

type PromiseExecutor = (resolve: (value?: unknown) => void, reject: (reason?: unknown) => void) => void;
type PromiseHandler = (value: unknown) => unknown;

/** A pending task; `step`, when given, is what the scheduler calls once it is subscribed and settles. */
export function __ntsc_promise_task(step: StepFunction | null): unknown {
  const frame = __ntsc_async_alloc_frame(7);
  __ntsc_frame_store(frame, 0, 0);
  __ntsc_frame_store(frame, 1, PENDING);
  __ntsc_frame_store(frame, 2, undefined);
  __ntsc_frame_store(frame, 3, undefined);
  __ntsc_frame_store(frame, 4, null);
  __ntsc_frame_store(frame, 5, step);
  __ntsc_frame_store(frame, 6, 0);
  return frame;
}

/** `new Promise(executor)`: the executor runs now; a throw from it rejects. */
export function __ntsc_promise_new(executor: unknown, place: string = ""): unknown {
  if (typeof executor !== "function") throw new TypeError("Promise resolver is not a function");
  const task = __ntsc_promise_task(null);
  let settled = false;
  const resolve = (value?: unknown): void => {
    if (settled) return;
    settled = true;
    __ntsc_async_resolve(task, value);
  };
  const reject = (reason?: unknown): void => {
    if (settled) return;
    settled = true;
    __ntsc_async_reject(task, reason, place);
  };
  try {
    (executor as PromiseExecutor)(resolve, reject);
  } catch (error) {
    reject(error);
  }
  return task;
}

/** `promise.then(onFulfilled, onRejected)`: a new promise settled by the handler's result. `place` is where the call is written. */
export function __ntsc_promise_then(promise: unknown, onFulfilled?: unknown, onRejected?: unknown, place: string = ""): unknown {
  const next = __ntsc_promise_task((frame: unknown, value: unknown, isError: number): void => {
    const handler = isError !== 0 ? onRejected : onFulfilled;
    if (typeof handler !== "function") {
      if (isError !== 0) __ntsc_async_reject(frame, value, place);
      else __ntsc_async_resolve(frame, value);
      return;
    }
    try {
      __ntsc_async_resolve(frame, (handler as PromiseHandler)(value));
    } catch (error) {
      __ntsc_async_reject(frame, error, place);
    }
  });
  __ntsc_async_await(promise, next);
  return next;
}

/** `promise.catch(onRejected)`. */
export function __ntsc_promise_catch(promise: unknown, onRejected?: unknown, place: string = ""): unknown {
  return __ntsc_promise_then(promise, undefined, onRejected, place);
}

/** `promise.finally(onFinally)`: runs it either way, then passes the outcome on (or its own rejection). */
export function __ntsc_promise_finally(promise: unknown, onFinally?: unknown, place: string = ""): unknown {
  if (typeof onFinally !== "function") return __ntsc_promise_then(promise, onFinally, onFinally, place);
  const run = onFinally as () => unknown;
  return __ntsc_promise_then(
    promise,
    (value: unknown): unknown => __ntsc_promise_then(__ntsc_promise_resolve(run()), (): unknown => value),
    (reason: unknown): unknown => __ntsc_promise_then(__ntsc_promise_resolve(run()), (): unknown => {
      throw reason;
    }),
    place,
  );
}

/** `Promise.resolve(value)`: a promise is returned as is. */
export function __ntsc_promise_resolve(value?: unknown): unknown {
  if (__ntsc_async_is_task(value)) return value;
  const task = __ntsc_promise_task(null);
  __ntsc_async_resolve(task, value);
  return task;
}

/** `Promise.reject(reason)`. */
export function __ntsc_promise_reject(reason?: unknown, place: string = ""): unknown {
  const task = __ntsc_promise_task(null);
  __ntsc_async_reject(task, reason, place);
  return task;
}

/** `Promise.all(values)`: every value in order, or the first rejection. */
export function __ntsc_promise_all(values: unknown): unknown {
  const list = values as unknown[];
  const out = __ntsc_promise_task(null);
  const results: unknown[] = [];
  let remaining = list.length;
  for (let index = 0; index < list.length; index++) __ntsc_array_push_native(results, undefined);
  if (remaining === 0) {
    __ntsc_async_resolve(out, results);
    return out;
  }
  for (let index = 0; index < list.length; index++) {
    const at = index;
    __ntsc_promise_then(
      __ntsc_promise_resolve(list[index]),
      (value: unknown): unknown => {
        results[at] = value;
        remaining -= 1;
        if (remaining === 0) __ntsc_async_resolve(out, results);
        return undefined;
      },
      (reason: unknown): unknown => {
        __ntsc_async_reject(out, reason);
        return undefined;
      },
    );
  }
  return out;
}

/** `Promise.allSettled(values)`: `{ status, value | reason }` for each, in order. */
export function __ntsc_promise_all_settled(values: unknown): unknown {
  const list = values as unknown[];
  const out = __ntsc_promise_task(null);
  const results: unknown[] = [];
  let remaining = list.length;
  for (let index = 0; index < list.length; index++) __ntsc_array_push_native(results, undefined);
  if (remaining === 0) {
    __ntsc_async_resolve(out, results);
    return out;
  }
  for (let index = 0; index < list.length; index++) {
    const at = index;
    const settle = (entry: unknown): unknown => {
      results[at] = entry;
      remaining -= 1;
      if (remaining === 0) __ntsc_async_resolve(out, results);
      return undefined;
    };
    __ntsc_promise_then(
      __ntsc_promise_resolve(list[index]),
      (value: unknown): unknown => settle({ status: "fulfilled", value: value }),
      (reason: unknown): unknown => settle({ status: "rejected", reason: reason }),
    );
  }
  return out;
}

/** `Promise.race(values)`: the first to settle. */
export function __ntsc_promise_race(values: unknown): unknown {
  const list = values as unknown[];
  const out = __ntsc_promise_task(null);
  for (let index = 0; index < list.length; index++) {
    __ntsc_promise_then(
      __ntsc_promise_resolve(list[index]),
      (value: unknown): unknown => {
        __ntsc_async_resolve(out, value);
        return undefined;
      },
      (reason: unknown): unknown => {
        __ntsc_async_reject(out, reason);
        return undefined;
      },
    );
  }
  return out;
}

/**
 * captureRejections: the rejection of a promise an event listener returned
 * reaches the emitter — its `__ntsc_capture_rejection(error, event, ...args)`
 * (Node's `Symbol.for('nodejs.rejection')`), or else its 'error' event. The
 * events runtime calls this through its weak hook.
 */
export function __ntsc_async_capture_rejection(emitter: unknown, result: unknown, eventName: string, args: unknown[]): void {
  __ntsc_promise_then(result, undefined, (error: unknown): unknown => {
    const handler = __ntsc_json_plain_get_property_api(emitter, "__ntsc_capture_rejection");
    if (typeof handler === "function") {
      const callArgs: unknown[] = [error, eventName];
      for (let index = 0; index < args.length; index++) __ntsc_array_push_native(callArgs, args[index]);
      (handler as (...values: unknown[]) => unknown).apply(emitter, callArgs);
      return undefined;
    }
    const emit = __ntsc_json_plain_get_property_api(emitter, "emit") as (...values: unknown[]) => unknown;
    emit.apply(emitter, ["error", error]);
    return undefined;
  });
}

