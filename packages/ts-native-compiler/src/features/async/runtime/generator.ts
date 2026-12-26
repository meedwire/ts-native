/**
 * What a generator is for the program: `next`, `return` and `throw` over the frame of its body, a state machine
 * (`optimizer/lower-async-pass.ts`). Woven only into programs that write `function*`, and without the promise queue.
 *
 * The frame is that of an async function; two slots have another use: [1] flags, [3] the iterator of the `yield*` under way.
 */
import { __ntsc_frame_load, __ntsc_frame_store } from "native:ts";

// Literals below, which the compiler tests in place. Flags: 0 at a `yield` or before the start, 1 done, 2 running, 3 at a `yield*`; the body
// writes all but the third. The way the body goes on (`mode`): 0 with the value of `yield`, 1 throwing it, 2 returning it.
type StepFunction = (frame: unknown, value: unknown, mode: number) => unknown;
interface Step { readonly done?: boolean; readonly value?: unknown }
interface Walk { next(value?: unknown): Step; return?(value?: unknown): Step; throw?(error?: unknown): Step }
interface Walked { [Symbol.iterator](): Walk }

/** Runs the body up to the next value, or to its end: the flags of the frame say which. */
export function __ntsc_generator_resume(frame: unknown, value: unknown, mode: number): unknown {
  const flags = __ntsc_frame_load(frame, 1) as number;
  if (flags === 2) throw new TypeError("Generator is already running");
  if (flags === 1) {
    if (mode === 1) throw value;
    return mode === 2 ? value : undefined;
  }
  __ntsc_frame_store(frame, 1, 2);
  if (flags === 3) return __ntsc_generator_delegate(frame, value, mode);
  const out = (__ntsc_frame_load(frame, 5) as StepFunction)(frame, value, mode);
  return (__ntsc_frame_load(frame, 1) as number) === 3 ? __ntsc_generator_delegate(frame, undefined, 0) : out;
}

/** `yield*`: what comes in goes to the inner iterator until its end; then the body goes on, up to another `yield*` or out. */
function __ntsc_generator_delegate(frame: unknown, value: unknown, mode: number): unknown {
  while (true) {
    __ntsc_frame_store(frame, 1, 2);
    try {
      const step = __ntsc_generator_forward(__ntsc_frame_load(frame, 3) as Walk, value, mode);
      value = step.value;
      if (step.done !== true) {
        __ntsc_frame_store(frame, 1, 3);
        return value;
      }
      if (mode === 1) mode = 0;
    } catch (error) {
      value = error;
      mode = 1;
    }
    __ntsc_frame_store(frame, 3, undefined);
    const out = (__ntsc_frame_load(frame, 5) as StepFunction)(frame, value, mode);
    if ((__ntsc_frame_load(frame, 1) as number) !== 3) return out;
    value = undefined;
    mode = 0;
  }
}

function __ntsc_generator_forward(walk: Walk, value: unknown, mode: number): Step {
  if (mode === 0) return walk.next(value);
  if (mode === 2) return walk.return === undefined ? { value, done: true } : walk.return(value);
  if (walk.throw !== undefined) return walk.throw(value);
  walk.return?.();
  throw new TypeError("The iterator does not provide a 'throw' method.");
}

class __ntsc_generator_List {
  #at = 0;
  readonly #list: readonly unknown[];
  constructor(list: readonly unknown[]) { this.#list = list; }
  next(): Step {
    const at = this.#at;
    if (at >= this.#list.length) return { value: undefined, done: true };
    this.#at = at + 1;
    return { value: this.#list[at], done: false };
  }
}

/** The iterator that a `yield*` walks. */
export function __ntsc_generator_walk(source: Walked | readonly unknown[]): Walk {
  return Array.isArray(source) ? new __ntsc_generator_List(source) : (source as Walked)[Symbol.iterator]();
}

function __ntsc_generator_step(frame: unknown, value: unknown, mode: number): Step {
  const out = __ntsc_generator_resume(frame, value, mode);
  return { value: out, done: (__ntsc_frame_load(frame, 1) as number) === 1 };
}

class __ntsc_generator_Object {
  readonly #frame: unknown;
  constructor(frame: unknown) { this.#frame = frame; }
  next(value?: unknown): Step { return __ntsc_generator_step(this.#frame, value, 0); }
  return(value?: unknown): Step { return __ntsc_generator_step(this.#frame, value, 2); }
  throw(error?: unknown): Step { return __ntsc_generator_step(this.#frame, error, 1); }
  [Symbol.iterator](): this { return this; }
  static frame(generator: __ntsc_generator_Object): unknown { return generator.#frame; }
}

/** The generator of a frame whose body did not start. */
export function __ntsc_generator_make(frame: unknown): unknown {
  return new __ntsc_generator_Object(frame);
}

/** What `for...of` runs, in place of the object: with `__ntsc_generator_resume` and this one it makes no `{ value, done }`. */
export function __ntsc_generator_frame(generator: __ntsc_generator_Object): unknown {
  return __ntsc_generator_Object.frame(generator);
}

export function __ntsc_generator_ended(frame: unknown): boolean {
  return (__ntsc_frame_load(frame, 1) as number) === 1;
}
