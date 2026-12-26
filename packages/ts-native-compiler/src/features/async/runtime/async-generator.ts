/**
 * What an async generator is for the program: `next`, `return` and `throw` give a promise each, and wait in line for the body, a state machine
 * (`optimizer/lower-async-pass.ts`) that also stops at each `await`. Woven only into programs that write `async function*`, or a `for await` over what may not be async.
 *
 * The frame is that of an async function, and nobody waits for it, so its slots have another use: [1] flags, [2] the promise of the request that the
 * body answers now, [3] the iterator of the `yield*` under way, [4] the last of the requests that wait, which are a ring.
 */
import { __ntsc_frame_load, __ntsc_frame_store } from "native:ts";
import { __ntsc_generator_walk } from "./generator.ts";
import { __ntsc_async_reject, __ntsc_async_resolve, __ntsc_promise_reject, __ntsc_promise_resolve, __ntsc_promise_task, __ntsc_promise_then } from "./index.ts";

// Literals below, which the compiler tests in place. Flags: 0 at a `yield` or before the start, 1 done, 2 running or waiting for a promise, 3 at a
// `yield*`. The way the body goes on (`mode`): 0 with the value of `yield`, 1 throwing it, 2 returning it.
type StepFunction = (frame: unknown, value: unknown, mode: number) => void;
interface Step { readonly done?: boolean; readonly value?: unknown }
interface Walk { next(value?: unknown): unknown; return?(value?: unknown): unknown; throw?(error?: unknown): unknown }
interface PlainWalk { next(value?: unknown): Step; return?(value?: unknown): Step; throw?(error?: unknown): Step }
interface Walked { [Symbol.asyncIterator]?(): Walk }
interface Request { readonly value: unknown; readonly mode: number; readonly task: unknown; next: Request | null }

function __ntsc_async_generator_ask(frame: unknown, value: unknown, mode: number): unknown {
  const task = __ntsc_promise_task(null);
  if (__ntsc_frame_load(frame, 2) === null) {
    __ntsc_frame_store(frame, 2, task);
    __ntsc_async_generator_start(frame, value, mode);
    return task;
  }
  const request: Request = { value, mode, task, next: null }, last = __ntsc_frame_load(frame, 4) as Request | null;
  request.next = last === null ? request : last.next;
  if (last !== null) last.next = request;
  __ntsc_frame_store(frame, 4, request);
  return task;
}

/** The body goes on, for the request whose promise is in the frame. */
function __ntsc_async_generator_start(frame: unknown, value: unknown, mode: number): void {
  const flags = __ntsc_frame_load(frame, 1) as number;
  __ntsc_frame_store(frame, 1, 2);
  if (mode !== 2) {
    __ntsc_async_generator_go(frame, flags, value, mode);
    return;
  }
  // What `return` is given is waited for before the body knows of it.
  __ntsc_promise_then(
    __ntsc_promise_resolve(value),
    (given: unknown): void => __ntsc_async_generator_go(frame, flags, given, 2),
    (error: unknown): void => __ntsc_async_generator_go(frame, flags, error, 1),
  );
}

function __ntsc_async_generator_go(frame: unknown, flags: number, value: unknown, mode: number): void {
  if (flags === 3) __ntsc_async_generator_forward(frame, value, mode);
  else if (flags !== 1) (__ntsc_frame_load(frame, 5) as StepFunction)(frame, value, mode);
  else {
    __ntsc_async_generator_over(frame, value, mode);
    __ntsc_async_generator_next(frame);
  }
}

/** The answer of a generator that ended. */
function __ntsc_async_generator_over(frame: unknown, value: unknown, mode: number): void {
  const task = __ntsc_async_generator_answered(frame, 1);
  if (mode === 1) __ntsc_async_reject(task, value);
  else __ntsc_async_resolve(task, { value: mode === 2 ? value : undefined, done: true });
}

function __ntsc_async_generator_answered(frame: unknown, flags: number): unknown {
  const task = __ntsc_frame_load(frame, 2);
  __ntsc_frame_store(frame, 1, flags);
  __ntsc_frame_store(frame, 2, null);
  return task;
}

/** The body stopped: the first request that waits is the next one. */
function __ntsc_async_generator_next(frame: unknown): void {
  while (true) {
    const last = __ntsc_frame_load(frame, 4) as Request | null;
    if (last === null) return;
    const { value, mode, task, next } = last.next!;
    __ntsc_frame_store(frame, 4, last.next === last ? null : last);
    last.next = next;
    __ntsc_frame_store(frame, 2, task);
    if (mode === 2 || (__ntsc_frame_load(frame, 1) as number) !== 1) {
      __ntsc_async_generator_start(frame, value, mode);
      return;
    }
    __ntsc_async_generator_over(frame, value, mode);
  }
}

/** `yield value`, already waited for. */
export function __ntsc_async_generator_yield(frame: unknown, value: unknown): void {
  __ntsc_async_generator_stop(frame, 0, value);
}

function __ntsc_async_generator_stop(frame: unknown, flags: number, value: unknown): void {
  __ntsc_async_resolve(__ntsc_async_generator_answered(frame, flags), { value, done: false });
  __ntsc_async_generator_next(frame);
}

/** The body returned. */
export function __ntsc_async_generator_end(frame: unknown, value: unknown): void {
  __ntsc_async_generator_over(frame, value, 2);
  __ntsc_async_generator_next(frame);
}

/** An exception left the body. If the body did not start, it left a parameter, and goes up to who made the call. */
export function __ntsc_async_generator_fail(frame: unknown, error: unknown, place: string): void {
  if ((__ntsc_frame_load(frame, 1) as number) !== 2) throw error;
  __ntsc_async_reject(__ntsc_async_generator_answered(frame, 1), error, place);
  __ntsc_async_generator_next(frame);
}

/** `yield*`: goes on until the inner iterator ends, or gives a value and waits for a request. */
export function __ntsc_async_generator_delegate(frame: unknown, source: Walked | readonly unknown[]): void {
  try {
    __ntsc_frame_store(frame, 3, __ntsc_async_generator_walk(source));
  } catch (error) {
    __ntsc_async_generator_leave(frame, error, 1);
    return;
  }
  __ntsc_async_generator_forward(frame, undefined, 0);
}

/** The inner iterator ended, or failed: the body goes on after its `yield*`. */
function __ntsc_async_generator_leave(frame: unknown, value: unknown, mode: number): void {
  __ntsc_frame_store(frame, 3, undefined);
  (__ntsc_frame_load(frame, 5) as StepFunction)(frame, value, mode);
}

function __ntsc_async_generator_forward(frame: unknown, value: unknown, mode: number): void {
  const walk = __ntsc_frame_load(frame, 3) as Walk;
  let step: unknown;
  try {
    if (mode === 0) step = walk.next(value);
    else if (mode === 2) {
      if (walk.return === undefined) {
        __ntsc_async_generator_leave(frame, value, 2);
        return;
      }
      step = walk.return(value);
    } else if (walk.throw !== undefined) step = walk.throw(value);
    else {
      const missing = new TypeError("The iterator does not provide a 'throw' method.");
      __ntsc_promise_then(
        __ntsc_promise_resolve(walk.return?.()),
        (): void => __ntsc_async_generator_leave(frame, missing, 1),
        (error: unknown): void => __ntsc_async_generator_leave(frame, error, 1),
      );
      return;
    }
  } catch (error) {
    __ntsc_async_generator_leave(frame, error, 1);
    return;
  }
  __ntsc_promise_then(
    __ntsc_promise_resolve(step),
    (result: unknown): void => {
      const { value: given, done } = result as Step;
      if (done === true) __ntsc_async_generator_leave(frame, given, mode === 2 ? 2 : 0);
      else __ntsc_async_generator_stop(frame, 3, given);
    },
    (error: unknown): void => __ntsc_async_generator_leave(frame, error, 1),
  );
}

/** A list or a plain iterator, asked as an async one: each value is waited for. */
class __ntsc_async_generator_Plain {
  readonly #walk: PlainWalk;
  constructor(walk: PlainWalk) { this.#walk = walk; }
  next(value?: unknown): unknown { return this.#settled(this.#walk.next(value)); }
  return(value?: unknown): unknown {
    return this.#walk.return === undefined ? __ntsc_promise_resolve({ value, done: true }) : this.#settled(this.#walk.return(value));
  }
  throw(error?: unknown): unknown { return this.#walk.throw === undefined ? __ntsc_promise_reject(error) : this.#settled(this.#walk.throw(error)); }
  #settled({ value, done }: Step): unknown {
    return __ntsc_promise_then(__ntsc_promise_resolve(value), (given: unknown): Step => ({ value: given, done: done === true }));
  }
}

/** The iterator of `yield*`, and of a `for await` over what may not be async. */
export function __ntsc_async_generator_walk(source: Walked | readonly unknown[]): Walk {
  if (!Array.isArray(source)) {
    const walked = source as Walked;
    if (walked[Symbol.asyncIterator] !== undefined) return walked[Symbol.asyncIterator]();
  }
  return new __ntsc_async_generator_Plain(__ntsc_generator_walk(source as readonly unknown[]));
}

class __ntsc_async_generator_Object {
  readonly #frame: unknown;
  constructor(frame: unknown) { this.#frame = frame; }
  next(value?: unknown): unknown { return __ntsc_async_generator_ask(this.#frame, value, 0); }
  return(value?: unknown): unknown { return __ntsc_async_generator_ask(this.#frame, value, 2); }
  throw(error?: unknown): unknown { return __ntsc_async_generator_ask(this.#frame, error, 1); }
  [Symbol.asyncIterator](): this { return this; }
}

/** The generator of a frame whose body did not start. */
export function __ntsc_async_generator_make(frame: unknown): unknown {
  __ntsc_frame_store(frame, 2, null);
  return new __ntsc_async_generator_Object(frame);
}
