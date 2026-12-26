/**
 * native:threads: background(), parallel() and worker(). Everything here runs
 * in the program's own thread; what a thread does is in work.ts, and how a
 * value and a thread come and go, in message.ts and pool.ts.
 */
import { foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_mem_value_address_native } from "native:ts";
import { setInterval as __ntsc_threads_every } from "native:timers";
import type { NativeTimeout } from "native:timers";
import "../../timers/runtime/signal.ts";
import {
  __ntsc_threads_refusal, __NTSC_THREADS_CLOSE, __NTSC_THREADS_EACH, __NTSC_THREADS_MESSAGE, __NTSC_THREADS_OPEN, __NTSC_THREADS_RUN,
} from "./work.ts";
import type { __ntsc_threads_Task, __ntsc_threads_Work } from "./work.ts";

const __ntsc_threads_c = foreign.lib("c");
const __ntsc_threads_answers = __ntsc_threads_c.fn<(timer: usize) => ptr>("ntsc_threads_answers");
const __ntsc_threads_pool = __ntsc_threads_c.fn<(answers: ptr, limit: usize) => ptr>("ntsc_threads_pool");
const __ntsc_threads_limit = __ntsc_threads_c.fn<(pool: ptr) => usize>("ntsc_threads_limit");
const __ntsc_threads_send = __ntsc_threads_c.fn<(pool: ptr, array: ptr, id: usize) => usize>("ntsc_threads_send");
const __ntsc_threads_drop = __ntsc_threads_c.fn<(pool: ptr, id: usize) => usize>("ntsc_threads_drop");
const __ntsc_threads_take = __ntsc_threads_c.fn<(answers: ptr, array: ptr) => usize>("ntsc_threads_take");

// Weak hooks of the EventTarget runtime (features/events/index.ts): without it no AbortSignal exists.
function __ntsc_threads_hook_signal_state(_signal: unknown): number { return -1; }
function __ntsc_threads_hook_signal_reason(_signal: unknown): unknown { return undefined; }
function __ntsc_threads_hook_on_abort(_signal: unknown, _listener: () => void): () => void { return (): void => {}; }

interface __ntsc_threads_Options {
  signal?: unknown;
  threads?: number;
}

type __ntsc_threads_Settle = (value: unknown, failed: boolean) => void;

/** A work that was sent. `settle` is null once nobody waits for its answer. */
interface __ntsc_threads_Ticket {
  readonly id: number;
  settle: __ntsc_threads_Settle | null;
}

/** The works sent and not answered, by their number; a number is used again after its answer. */
const __ntsc_threads_waiting: (__ntsc_threads_Ticket | null)[] = [];
const __ntsc_threads_numbers: number[] = [];
/** How many of them somebody waits for: the process stays only for these. */
let __ntsc_threads_pending = 0;
/** Of the program: the timer that a thread signals, the list of answers, and the group with a thread for each core. */
let __ntsc_threads_timer: NativeTimeout | null = null;
let __ntsc_threads_list = 0;
let __ntsc_threads_shared = 0;
/** Groups with fewer threads, by how many: parallel() with the option `threads` uses them. */
const __ntsc_threads_smaller: number[] = [];
/** Groups of one thread that closed workers left. */
const __ntsc_threads_spare: number[] = [];

/** Runs in the program's thread when answers arrive. */
function __ntsc_threads_deliver(): void {
  const output: unknown[] = [undefined];
  const address = __ntsc_mem_value_address_native(output);
  let taken = __ntsc_threads_take(__ntsc_threads_list, address);
  while (taken !== 0) {
    const failed = taken % 2 === 1;
    __ntsc_threads_finish((taken - (failed ? 1 : 0)) / 2, output[0], failed);
    taken = __ntsc_threads_take(__ntsc_threads_list, address);
  }
}

function __ntsc_threads_leave(ticket: __ntsc_threads_Ticket): __ntsc_threads_Settle | null {
  const settle = ticket.settle;
  if (settle === null) return null;
  ticket.settle = null;
  __ntsc_threads_pending -= 1;
  if (__ntsc_threads_pending === 0) __ntsc_threads_timer?.unref();
  return settle;
}

function __ntsc_threads_free(id: number): void {
  __ntsc_threads_waiting[id - 1] = null;
  __ntsc_threads_numbers.push(id);
}

function __ntsc_threads_finish(id: number, value: unknown, failed: boolean): void {
  const ticket = __ntsc_threads_waiting[id - 1];
  if (ticket === undefined || ticket === null) return;
  __ntsc_threads_free(id);
  const settle = __ntsc_threads_leave(ticket);
  if (settle !== null) settle(value, failed);
}

/** Nobody waits for these works anymore: the ones that no thread took leave the queue, and the answers of the others are thrown away. */
function __ntsc_threads_abandon(pool: number, tickets: readonly __ntsc_threads_Ticket[]): void {
  for (const ticket of tickets) {
    if (__ntsc_threads_leave(ticket) !== null && __ntsc_threads_drop(pool, ticket.id) !== 0) __ntsc_threads_free(ticket.id);
  }
}

function __ntsc_threads_group(limit: number): number {
  if (__ntsc_threads_timer === null) {
    // The time never comes; ntsc_timer_signal runs it.
    const timer = __ntsc_threads_every(__ntsc_threads_deliver, 2147483647);
    timer.unref();
    __ntsc_threads_timer = timer;
    __ntsc_threads_list = mem.addr(__ntsc_threads_answers(timer.id));
  }
  const pool = __ntsc_threads_list === 0 ? 0 : mem.addr(__ntsc_threads_pool(__ntsc_threads_list, limit));
  if (pool === 0) throw new RangeError("No thread could be made");
  return pool;
}

function __ntsc_threads_common(): number {
  if (__ntsc_threads_shared === 0) __ntsc_threads_shared = __ntsc_threads_group(0);
  return __ntsc_threads_shared;
}

/** The group with at most `threads` threads; the cores say how many there can be. */
function __ntsc_threads_at_most(threads: number | undefined): number {
  const common = __ntsc_threads_common();
  if (threads === undefined) return common;
  if (!(threads >= 1)) throw new RangeError("`threads` must be at least 1");
  const limit = Math.floor(threads);
  if (limit >= __ntsc_threads_limit(common)) return common;
  while (__ntsc_threads_smaller.length <= limit) __ntsc_threads_smaller.push(0);
  let pool = __ntsc_threads_smaller[limit]!;
  if (pool === 0) {
    pool = __ntsc_threads_group(limit);
    __ntsc_threads_smaller[limit] = pool;
  }
  return pool;
}

/** Sends a work to a group; `settle` runs once, later. Throws when a value cannot go. */
function __ntsc_threads_post(pool: number, work: __ntsc_threads_Work, settle: __ntsc_threads_Settle): __ntsc_threads_Ticket {
  const input: __ntsc_threads_Work[] = [work];
  const id = __ntsc_threads_numbers.pop() ?? __ntsc_threads_waiting.length + 1;
  const ticket: __ntsc_threads_Ticket = { id, settle };
  if (id > __ntsc_threads_waiting.length) __ntsc_threads_waiting.push(ticket);
  else __ntsc_threads_waiting[id - 1] = ticket;
  const refused = __ntsc_threads_send(pool, __ntsc_mem_value_address_native(input), id);
  if (refused !== 0) {
    __ntsc_threads_free(id);
    throw __ntsc_threads_refusal(refused);
  }
  if (__ntsc_threads_pending === 0) __ntsc_threads_timer?.ref();
  __ntsc_threads_pending += 1;
  return ticket;
}

/** Calls `aborted` with the reason when the signal aborts; returns what stops the watch. */
function __ntsc_threads_watch(signal: unknown, aborted: (reason: unknown) => void): () => void {
  if (signal === undefined) return (): void => {};
  return __ntsc_threads_hook_on_abort(signal, (): void => { aborted(__ntsc_threads_hook_signal_reason(signal)); });
}

export function background(task: __ntsc_threads_Task, options?: __ntsc_threads_Options): Promise<unknown> {
  return new Promise<unknown>((resolve, reject) => {
    const signal = options?.signal;
    if (__ntsc_threads_hook_signal_state(signal) === 1) {
      reject(__ntsc_threads_hook_signal_reason(signal));
      return;
    }
    const pool = __ntsc_threads_common();
    let forget = (): void => {};
    const ticket = __ntsc_threads_post(pool, { kind: __NTSC_THREADS_RUN, task, setup: null, items: [], start: 0 }, (value, failed) => {
      forget();
      if (failed) reject(value);
      else resolve(value);
    });
    forget = __ntsc_threads_watch(signal, (reason) => {
      __ntsc_threads_abandon(pool, [ticket]);
      reject(reason);
    });
  });
}

export function parallel(items: readonly unknown[], task: __ntsc_threads_Task, options?: __ntsc_threads_Options): Promise<unknown[]> {
  return new Promise<unknown[]>((resolve, reject) => {
    const signal = options?.signal;
    if (__ntsc_threads_hook_signal_state(signal) === 1) {
      reject(__ntsc_threads_hook_signal_reason(signal));
      return;
    }
    const count = items.length;
    const results: unknown[] = [];
    if (count === 0) {
      resolve(results);
      return;
    }
    const pool = __ntsc_threads_at_most(options?.threads);
    // More blocks than threads: one that ends early takes another block.
    const blocks = Math.min(count, __ntsc_threads_limit(pool) * 4);
    for (let at = 0; at < count; at += 1) results.push(undefined);
    const tickets: __ntsc_threads_Ticket[] = [];
    let forget = (): void => {};
    let missing = blocks;
    /** The blocks that no thread took yet are not done. */
    const stop = (reason: unknown): void => {
      missing = 0;
      forget();
      __ntsc_threads_abandon(pool, tickets);
      reject(reason);
    };
    const send = (first: number, end: number): void => {
      const work = { kind: __NTSC_THREADS_EACH, task, setup: null, items: items.slice(first, end), start: first };
      tickets.push(__ntsc_threads_post(pool, work, (value, failed) => {
        if (missing <= 0) return;
        if (failed) {
          stop(value);
          return;
        }
        if (Array.isArray(value)) for (let at = 0; at < value.length; at += 1) results[first + at] = value[at];
        missing -= 1;
        if (missing > 0) return;
        forget();
        resolve(results);
      }));
    };
    try {
      for (let block = 0; block < blocks; block += 1) send(Math.floor((block * count) / blocks), Math.floor(((block + 1) * count) / blocks));
    } catch (error) {
      stop(error);
      return;
    }
    forget = __ntsc_threads_watch(signal, stop);
  });
}

/** A thread that keeps what `setup` made and answers one message at a time, in order. */
export class __ntsc_threads_Worker {
  private pool: number;
  private failure: unknown;
  private failed: boolean;

  constructor(setup: () => __ntsc_threads_Task) {
    this.pool = __ntsc_threads_spare.pop() ?? __ntsc_threads_group(1);
    this.failure = undefined;
    this.failed = false;
    __ntsc_threads_post(this.pool, { kind: __NTSC_THREADS_OPEN, task: null, setup, items: [], start: 0 }, (value, failed) => {
      this.failure = value;
      this.failed = failed;
    });
  }

  send(message: unknown): Promise<unknown> {
    return new Promise<unknown>((resolve, reject) => {
      if (this.pool === 0) throw new Error("The worker is closed");
      __ntsc_threads_post(this.pool, { kind: __NTSC_THREADS_MESSAGE, task: null, setup: null, items: [message], start: 0 }, (value, failed) => {
        // Without a setup no message has an answer: its error is what explains.
        if (this.failed) reject(this.failure);
        else if (failed) reject(value);
        else resolve(value);
      });
    });
  }

  /** What was already sent is still answered; then the thread is free for another worker. */
  close(): void {
    const pool = this.pool;
    if (pool === 0) return;
    this.pool = 0;
    __ntsc_threads_post(pool, { kind: __NTSC_THREADS_CLOSE, task: null, setup: null, items: [], start: 0 }, () => {
      __ntsc_threads_spare.push(pool);
    });
  }
}

export function worker(setup: () => __ntsc_threads_Task): __ntsc_threads_Worker {
  return new __ntsc_threads_Worker(setup);
}
