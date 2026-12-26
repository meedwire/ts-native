/** What goes to a thread and what a thread does with it. The second part runs in the copy of the program. */
import { abi, foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { __ntsc_mem_value_address_native } from "native:ts";
import "./pool.ts";
import "./image.ts";

export type __ntsc_threads_Task = (input: unknown, index: number) => unknown;

/** Runs the task once. */
export const __NTSC_THREADS_RUN = 0;
/** Runs the task for each of the items. */
export const __NTSC_THREADS_EACH = 1;
/** `setup` makes what receives the messages of a worker. */
export const __NTSC_THREADS_OPEN = 2;
/** The only item is a message for it. */
export const __NTSC_THREADS_MESSAGE = 3;
/** The worker is done. */
export const __NTSC_THREADS_CLOSE = 4;

export interface __ntsc_threads_Work {
  kind: number;
  task: __ntsc_threads_Task | null;
  setup: (() => __ntsc_threads_Task) | null;
  items: readonly unknown[];
  /** The index of the first item. */
  start: number;
}

const __ntsc_threads_work_c = foreign.lib("c");
const __ntsc_threads_receive = __ntsc_threads_work_c.fn<(array: ptr) => void>("ntsc_threads_receive");
const __ntsc_threads_answer = __ntsc_threads_work_c.fn<(array: ptr, failed: usize) => usize>("ntsc_threads_answer");
const __ntsc_threads_rest = __ntsc_threads_work_c.fn<() => void>("ntsc_threads_rest");

/** Why a value cannot go to another thread, from the number that the message's writer gives (message.ts). */
export function __ntsc_threads_refusal(reason: number): Error {
  if (reason === 1) return new RangeError("Out of memory for another thread");
  if (reason === 2) return new TypeError("A function cannot go to another thread");
  return new TypeError("Only plain objects, arrays, strings, numbers, booleans and errors can go to another thread");
}

/** An error of the program's own class carries its class, which has functions and cannot go: its name and message go. */
function __ntsc_threads_plain(error: Error): Error {
  const plain = new Error(error.message);
  plain.name = error.name;
  return plain;
}

/** The thread's own: what receives the messages of its worker. */
let __ntsc_threads_receiver: __ntsc_threads_Task | null = null;

function __ntsc_threads_do(work: __ntsc_threads_Work): unknown {
  if (work.kind === __NTSC_THREADS_CLOSE) {
    __ntsc_threads_receiver = null;
    return undefined;
  }
  if (work.kind === __NTSC_THREADS_MESSAGE) {
    const receiver = __ntsc_threads_receiver;
    if (receiver === null) throw new Error("The worker did not start");
    return receiver(work.items[0], 0);
  }
  const setup = work.setup;
  if (setup !== null) {
    __ntsc_threads_receiver = setup();
    return undefined;
  }
  const task = work.task;
  if (task === null) return undefined;
  if (work.kind === __NTSC_THREADS_RUN) return task(undefined, 0);
  const results: unknown[] = [];
  let at = 0;
  while (at < work.items.length) {
    results.push(task(work.items[at], work.start + at));
    __ntsc_threads_rest();
    at += 1;
  }
  return results;
}

/** One work, from its message to its answer. */
function ntsc_threads_run(): void {
  const input: __ntsc_threads_Work[] = [{ kind: __NTSC_THREADS_CLOSE, task: null, setup: null, items: [], start: 0 }];
  __ntsc_threads_receive(__ntsc_mem_value_address_native(input));
  const output: unknown[] = [undefined];
  let failed = 0;
  try {
    output[0] = __ntsc_threads_do(input[0]!);
  } catch (error) {
    output[0] = error;
    failed = 1;
  }
  const refused = __ntsc_threads_answer(__ntsc_mem_value_address_native(output), failed);
  if (refused !== 0) {
    const error = output[0];
    output[0] = failed === 1 && error instanceof Error ? __ntsc_threads_plain(error) : __ntsc_threads_refusal(refused);
    __ntsc_threads_answer(__ntsc_mem_value_address_native(output), 1);
  }
  __ntsc_threads_rest();
}
abi.c(ntsc_threads_run);
