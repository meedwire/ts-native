/**
 * The program is changed while it runs, and each change that reaches the code of the threads brings a whole new copy of it (an
 * *image*). A thread is of one image to its end: when the function of the next message is of another, a thread of that image takes
 * the place of this one, and the message. So what was asked before a change is answered by the code of before, all of it, and what
 * is asked after, by the new one. The messages of a worker bring no function: its thread stays, with what it keeps.
 *
 * In the copies this `imageNext` is what runs for the `poolNext` of pool.ts (`THREAD_LIVE` of features/threads/index.ts).
 * Contract: documentation/reference/THREADS.md.
 */
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { KIND_FUNCTION, MESSAGE_COUNT, MESSAGE_HEAD, recordBytes } from "./message.ts";
import {
  IMAGE_INSTANCE, IMAGE_LOOP, IMAGE_TEMPLATE, IMAGE_TEMPLATE_AT, IMAGE_TEMPLATE_BYTES, listTake, POOL_COND, POOL_HEAD, POOL_IDLE, POOL_MUTEX, POOL_QUEUED,
} from "./pool.ts";
import { threadBlockFree, threadBlockNew, threadRun } from "./start.ts";

"use raw";

const imageC = foreign.lib("c");
/** The newest image; ntsc_threads_own is the one of the thread that calls it. */
const imageNewest = imageC.fn<() => ptr>("ntsc_threads_image");
const imageOwn = imageC.fn<() => ptr>("ntsc_threads_own");
const imageLock = imageC.fn<(mutex: ptr) => i32>("pthread_mutex_lock");
const imageUnlock = imageC.fn<(mutex: ptr) => i32>("pthread_mutex_unlock");
const imageWait = imageC.fn<(cond: ptr, mutex: ptr) => i32>("pthread_cond_wait");
const imageCollect = imageC.fn<() => void>("ntsc_threads_collect");
const imageSleep = imageC.fn<(microseconds: i32) => i32>("usleep");
const imageExit = imageC.fn<(value: ptr) => void>("pthread_exit");

/** How many functions, the two addresses of each, and after them the image of before. */
const IMAGE_TASKS = 40;
const IMAGE_PAIRS = 48;

/** The image that has the copy at `code`; 0 when none has. */
function imageOf(code: usize): ptr {
  let image = imageNewest();
  while (image !== 0) {
    const count = mem.readUsize(image, IMAGE_TASKS);
    let at = 0;
    while (at < count) {
      if (mem.readUsize(image, IMAGE_PAIRS + at * 16 + 8) === code) return image;
      at = at + 1;
    }
    image = mem.readUsize(image, IMAGE_PAIRS + count * 16);
  }
  return 0;
}

/** The image that a message asks for; 0 when it brings no function. The work is its first record, and the function the next. */
function imageAsked(message: ptr): ptr {
  if (mem.readUsize(message, MESSAGE_COUNT) < 2) return 0;
  const work = message + MESSAGE_HEAD;
  const task = work + recordBytes(work);
  return mem.readUsize(task, 0) === KIND_FUNCTION ? imageOf(mem.readUsize(task, 8)) : 0;
}

/** Starts a thread of `image` for the group; 0 when there is no memory. */
function imageThread(image: ptr, pool: ptr): number {
  const bytes = mem.readUsize(image, IMAGE_INSTANCE);
  const block = threadBlockNew(bytes);
  if (block === 0) return 0;
  mem.copy(block + mem.readUsize(image, IMAGE_TEMPLATE_AT), mem.readUsize(image, IMAGE_TEMPLATE), mem.readUsize(image, IMAGE_TEMPLATE_BYTES));
  if (threadRun(block, bytes, mem.readUsize(image, IMAGE_LOOP), pool) !== 0) return 1;
  threadBlockFree(block);
  return 0;
}

export function imageNext(pool: ptr): ptr {
  imageLock(pool + POOL_MUTEX);
  while (mem.readUsize(pool, POOL_HEAD) === 0) {
    mem.writeUsize(pool, POOL_IDLE, mem.readUsize(pool, POOL_IDLE) + 1);
    imageWait(pool + POOL_COND, pool + POOL_MUTEX);
    mem.writeUsize(pool, POOL_IDLE, mem.readUsize(pool, POOL_IDLE) - 1);
  }
  const image = imageAsked(mem.readUsize(pool, POOL_HEAD));
  if (image !== 0 && image !== imageOwn()) {
    // The message stays the first, so what waits behind it keeps its turn.
    imageUnlock(pool + POOL_MUTEX);
    // Its code must not run here, whatever happens: without memory for a thread, this one waits for it.
    while (imageThread(image, pool) === 0) imageSleep(10000 as i32);
    imageCollect();
    imageExit(0);
  }
  const message = listTake(pool);
  mem.writeUsize(pool, POOL_QUEUED, mem.readUsize(pool, POOL_QUEUED) - 1);
  imageUnlock(pool + POOL_MUTEX);
  return message;
}
