/**
 * A group of threads and what they wait for: a queue of messages, taken in
 * order by whoever is free. Threads are born when there is work and no one free
 * for it, up to the group's limit, and stay. What they answer goes to one list
 * that all the groups share, and a timer of the program is signalled so that
 * its thread comes to take them (native:timers, as the network does).
 *
 * Every function here but the loop runs in the program's thread. The loop runs
 * in the copy of the program (ts-native-asm/thread-instance), so the
 * module variables it uses are the thread's own.
 */
import { abi, foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { timerPageAlloc } from "../../timers/runtime/pages.ts";
import "../../timers/runtime/signal.ts";
import { MESSAGE_ID, MESSAGE_NEXT, MESSAGE_NO_MEMORY, MESSAGE_STATUS, messagePack, messageUnpack } from "./message.ts";
import { threadCores } from "./cores.ts";
import { threadPlace } from "./place.ts";
import { threadBlockFree, threadBlockNew, threadRun } from "./start.ts";

"use raw";

const poolC = foreign.lib("c");
const poolMalloc = poolC.fn<(size: usize) => ptr>("malloc");
const poolFree = poolC.fn<(address: ptr) => void>("free");
const poolMutexInit = poolC.fn<(mutex: ptr, attributes: ptr) => i32>("pthread_mutex_init");
const poolLock = poolC.fn<(mutex: ptr) => i32>("pthread_mutex_lock");
const poolUnlock = poolC.fn<(mutex: ptr) => i32>("pthread_mutex_unlock");
const poolCondInit = poolC.fn<(cond: ptr, attributes: ptr) => i32>("pthread_cond_init");
const poolSignal = poolC.fn<(cond: ptr) => i32>("pthread_cond_signal");
const poolWait = poolC.fn<(cond: ptr, mutex: ptr) => i32>("pthread_cond_wait");
const poolTimerSignal = poolC.fn<(id: usize) => void>("ntsc_timer_signal");
const poolImage = poolC.fn<() => ptr>("ntsc_threads_image");
const poolBind = poolC.fn<(instance: ptr) => void>("ntsc_threads_bind");
const poolInit = poolC.fn<() => void>("ntsc_threads_init");
const poolRun = poolC.fn<() => void>("ntsc_threads_run");
const poolLive = poolC.fn<() => usize>("ntsc_threads_live");
const poolCollect = poolC.fn<() => void>("ntsc_threads_collect");
const poolEnterAddress = foreign.addressOf(ntsc_threads_enter);
const poolCall = foreign.indirect<(argument: ptr) => ptr>();

// A list of messages: a mutex and its two ends. A group has a condition and its counts after it.
export const POOL_MUTEX = 0;
export const POOL_HEAD = 64;
const POOL_TAIL = 72;
export const POOL_COND = 128;
const POOL_ANSWERS = 192;
const POOL_LIMIT = 200;
const POOL_THREADS = 208;
export const POOL_IDLE = 216;
export const POOL_QUEUED = 224;
/** Only of the list of answers. */
const POOL_TIMER = 192;
const POOL_BYTES = 256;

// What ntsc_threads_image() has.
export const IMAGE_INSTANCE = 0;
export const IMAGE_TEMPLATE = 8;
export const IMAGE_TEMPLATE_AT = 16;
export const IMAGE_TEMPLATE_BYTES = 24;
export const IMAGE_LOOP = 32;

const THREAD_GARBAGE = 8388608;

/** The thread's own: its group and the message it works on. */
let threadPool = 0;
let threadMessage = 0;
let threadWork = 0;
/** The live bytes that make the thread collect; 0 until the first collection. */
let threadGarbage = 0;

function listPush(list: ptr, message: ptr): void {
  const tail = mem.readUsize(list, POOL_TAIL);
  if (tail === 0) mem.writeUsize(list, POOL_HEAD, message);
  else mem.writeUsize(tail, MESSAGE_NEXT, message);
  mem.writeUsize(list, POOL_TAIL, message);
}

export function listTake(list: ptr): ptr {
  const message = mem.readUsize(list, POOL_HEAD);
  if (message === 0) return 0;
  const next = mem.readUsize(message, MESSAGE_NEXT);
  mem.writeUsize(list, POOL_HEAD, next);
  if (next === 0) mem.writeUsize(list, POOL_TAIL, 0);
  mem.writeUsize(message, MESSAGE_NEXT, 0);
  return message;
}

/** The list of answers, made before anything else of this file; the timer is the one to signal. 0 when there can be no threads. */
function ntsc_threads_answers(timer: usize): ptr {
  if (threadPlace() === 0) return 0;
  const answers = timerPageAlloc(POOL_BYTES);
  if (answers === 0) return 0;
  poolMutexInit(answers + POOL_MUTEX, 0);
  mem.writeUsize(answers, POOL_TIMER, timer);
  return answers;
}
abi.c(ntsc_threads_answers);

/** A group of at most `limit` threads (0: one for each core). */
function ntsc_threads_pool(answers: ptr, limit: usize): ptr {
  const pool = timerPageAlloc(POOL_BYTES);
  if (pool === 0) return 0;
  poolMutexInit(pool + POOL_MUTEX, 0);
  poolCondInit(pool + POOL_COND, 0);
  const cores = limit === 0 ? threadCores() : limit;
  mem.writeUsize(pool, POOL_ANSWERS, answers);
  mem.writeUsize(pool, POOL_LIMIT, cores === 0 ? 1 : cores);
  return pool;
}
abi.c(ntsc_threads_pool);

function ntsc_threads_limit(pool: ptr): usize {
  return mem.readUsize(pool, POOL_LIMIT);
}
abi.c(ntsc_threads_limit);

/** The first code of a thread: it still is the program's, so it may only make its copy reachable and go there. */
function ntsc_threads_enter(start: ptr): ptr {
  const block = mem.readUsize(start, 0);
  const pool = mem.readUsize(start, 8);
  const loop = mem.readUsize(start, 16);
  poolFree(start);
  poolBind(block);
  return poolCall(loop, pool);
}
abi.c(ntsc_threads_enter);

function poolGrow(pool: ptr): number {
  const image = poolImage();
  const bytes = mem.readUsize(image, IMAGE_INSTANCE);
  const block = threadBlockNew(bytes);
  if (block === 0) return 0;
  const start = poolMalloc(24);
  if (start === 0) {
    threadBlockFree(block);
    return 0;
  }
  mem.copy(block + mem.readUsize(image, IMAGE_TEMPLATE_AT), mem.readUsize(image, IMAGE_TEMPLATE), mem.readUsize(image, IMAGE_TEMPLATE_BYTES));
  mem.writeUsize(start, 0, block);
  mem.writeUsize(start, 8, pool);
  mem.writeUsize(start, 16, mem.readUsize(image, IMAGE_LOOP));
  if (threadRun(block, bytes, poolEnterAddress, start) !== 0) return 1;
  poolFree(start);
  threadBlockFree(block);
  return 0;
}

/** Sends the first element of `array` as work number `id`. Returns 0, or why it cannot go (message.ts). */
function ntsc_threads_send(pool: ptr, array: ptr, id: usize): usize {
  const message = messagePack(array);
  if (message < 8) return message;
  mem.writeUsize(message, MESSAGE_ID, id);
  poolLock(pool + POOL_MUTEX);
  listPush(pool, message);
  const queued = mem.readUsize(pool, POOL_QUEUED) + 1;
  mem.writeUsize(pool, POOL_QUEUED, queued);
  const idle = mem.readUsize(pool, POOL_IDLE);
  const threads = mem.readUsize(pool, POOL_THREADS);
  const grow = queued > idle && threads < mem.readUsize(pool, POOL_LIMIT) ? 1 : 0;
  if (grow !== 0) mem.writeUsize(pool, POOL_THREADS, threads + 1);
  poolUnlock(pool + POOL_MUTEX);
  if (idle !== 0) poolSignal(pool + POOL_COND);
  if (grow === 0 || poolGrow(pool) !== 0) return 0;
  // No thread was made; the others do the work, if there are others.
  poolLock(pool + POOL_MUTEX);
  mem.writeUsize(pool, POOL_THREADS, threads);
  poolUnlock(pool + POOL_MUTEX);
  if (threads !== 0) return 0;
  ntsc_threads_drop_run(pool, id);
  return MESSAGE_NO_MEMORY;
}
abi.c(ntsc_threads_send);

function ntsc_threads_drop_run(pool: ptr, id: usize): number {
  poolLock(pool + POOL_MUTEX);
  let before = 0;
  let message = mem.readUsize(pool, POOL_HEAD);
  while (message !== 0 && mem.readUsize(message, MESSAGE_ID) !== id) {
    before = message;
    message = mem.readUsize(message, MESSAGE_NEXT);
  }
  if (message !== 0) {
    const next = mem.readUsize(message, MESSAGE_NEXT);
    if (before === 0) mem.writeUsize(pool, POOL_HEAD, next);
    else mem.writeUsize(before, MESSAGE_NEXT, next);
    if (next === 0) mem.writeUsize(pool, POOL_TAIL, before);
    mem.writeUsize(pool, POOL_QUEUED, mem.readUsize(pool, POOL_QUEUED) - 1);
  }
  poolUnlock(pool + POOL_MUTEX);
  if (message === 0) return 0;
  poolFree(message);
  return 1;
}

/** Takes work `id` out of the queue; returns 0 when a thread already has it. */
function ntsc_threads_drop(pool: ptr, id: usize): usize {
  return ntsc_threads_drop_run(pool, id);
}
abi.c(ntsc_threads_drop);

/** The next answer goes to the first element of `array`; returns its work's number times two, plus one when it is an error, or 0. */
function ntsc_threads_take(answers: ptr, array: ptr): usize {
  poolLock(answers + POOL_MUTEX);
  const message = listTake(answers);
  poolUnlock(answers + POOL_MUTEX);
  if (message === 0) return 0;
  const taken = mem.readUsize(message, MESSAGE_ID) * 2 + mem.readUsize(message, MESSAGE_STATUS);
  messageUnpack(message, array);
  return taken;
}
abi.c(ntsc_threads_take);

// ---- in a thread --------------------------------------------------------------

function poolNext(pool: ptr): ptr {
  poolLock(pool + POOL_MUTEX);
  while (mem.readUsize(pool, POOL_HEAD) === 0) {
    mem.writeUsize(pool, POOL_IDLE, mem.readUsize(pool, POOL_IDLE) + 1);
    poolWait(pool + POOL_COND, pool + POOL_MUTEX);
    mem.writeUsize(pool, POOL_IDLE, mem.readUsize(pool, POOL_IDLE) - 1);
  }
  const message = listTake(pool);
  mem.writeUsize(pool, POOL_QUEUED, mem.readUsize(pool, POOL_QUEUED) - 1);
  poolUnlock(pool + POOL_MUTEX);
  return message;
}

/** The life of a thread. `ntsc_threads_init` makes the module variables that the tasks read. */
function ntsc_threads_loop(pool: ptr): ptr {
  poolInit();
  threadPool = pool;
  while (true) {
    threadMessage = poolNext(pool);
    poolRun();
  }
  return 0;
}
abi.c(ntsc_threads_loop);

/** The work goes to the first element of `array`. */
function ntsc_threads_receive(array: ptr): void {
  threadWork = mem.readUsize(threadMessage, MESSAGE_ID);
  messageUnpack(threadMessage, array);
}
abi.c(ntsc_threads_receive);

/**
 * Called between works, where nothing but the stack holds values: collects when
 * the heap doubled since the last time.
 */
function ntsc_threads_rest(): void {
  if (threadGarbage === 0) threadGarbage = THREAD_GARBAGE;
  if (poolLive() < threadGarbage) return;
  poolCollect();
  threadGarbage = poolLive() * 2 + THREAD_GARBAGE;
}
abi.c(ntsc_threads_rest);

/** Answers the work with the first element of `array`. Returns 0, or why it cannot go. */
function ntsc_threads_answer(array: ptr, failed: usize): usize {
  const message = messagePack(array);
  if (message < 8) return message;
  mem.writeUsize(message, MESSAGE_ID, threadWork);
  mem.writeUsize(message, MESSAGE_STATUS, failed);
  const answers = mem.readUsize(threadPool, POOL_ANSWERS);
  poolLock(answers + POOL_MUTEX);
  const first = mem.readUsize(answers, POOL_HEAD) === 0 ? 1 : 0;
  listPush(answers, message);
  poolUnlock(answers + POOL_MUTEX);
  // With others already waiting the program was told and did not come yet.
  if (first !== 0) poolTimerSignal(mem.readUsize(answers, POOL_TIMER));
  return 0;
}
abi.c(ntsc_threads_answer);
