/**
 * What a network thread hands to the program: a queue of records in memory of
 * the system, one box for each request or socket. A thread of the system client
 * posts; the program's thread takes. No function here allocates in the
 * program's heap, so any thread may run it.
 *
 * A post wakes the program by signalling the box's timer (native:timers): every
 * loop and host already waits for timers, so nothing else has to know the
 * network exists.
 *
 * Limits: above WEB_BOX_HIGH bytes waiting, the transport stops reading until
 * the program takes them down to WEB_BOX_LOW.
 */
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { timerPageAlloc, timerPageFree } from "../../timers/runtime/pages.ts";
import "../../timers/runtime/signal.ts";

"use raw";

const webBoxC = foreign.lib("c");
const webMalloc = webBoxC.fn<(size: usize) => ptr>("malloc");
const webFree = webBoxC.fn<(address: ptr) => void>("free");
const webMutexInit = webBoxC.fn<(mutex: ptr, attributes: ptr) => i32>("pthread_mutex_init");
const webMutexDestroy = webBoxC.fn<(mutex: ptr) => i32>("pthread_mutex_destroy");
const webMutexLock = webBoxC.fn<(mutex: ptr) => i32>("pthread_mutex_lock");
const webMutexUnlock = webBoxC.fn<(mutex: ptr) => i32>("pthread_mutex_unlock");
const webCondInit = webBoxC.fn<(cond: ptr, attributes: ptr) => i32>("pthread_cond_init");
const webCondDestroy = webBoxC.fn<(cond: ptr) => i32>("pthread_cond_destroy");
const webCondBroadcast = webBoxC.fn<(cond: ptr) => i32>("pthread_cond_broadcast");
const webCondWait = webBoxC.fn<(cond: ptr, mutex: ptr) => i32>("pthread_cond_wait");
const webSignalTimer = webBoxC.fn<(id: usize) => void>("ntsc_timer_signal");

// The kinds of record. records.ts has the same numbers for the program's side: a
// constant does not cross between a "use raw" module and an ordinary one.
export const WEB_RAW_HEAD = 1;
export const WEB_RAW_DATA = 2;
export const WEB_RAW_END = 3;
export const WEB_RAW_ERROR = 4;
export const WEB_RAW_WRITTEN = 5;

// The box: one page of its own (the program keeps the address as a number, and
// malloc's pointers on Android do not fit one).
export const WEB_BOX_MUTEX = 0;
export const WEB_BOX_COND = 64;
const WEB_BOX_HEAD = 128;
const WEB_BOX_TAIL = 136;
const WEB_BOX_QUEUED = 144;
const WEB_BOX_REFS = 152;
/** The program does not want more: posts are dropped. */
export const WEB_BOX_CLOSED = 156;
const WEB_BOX_TIMER = 160;
/** The transport stopped reading because the queue is full. */
export const WEB_BOX_PAUSED = 168;
/** The record being taken: its address, its kind's argument and its length. */
const WEB_BOX_CURRENT = 176;
export const WEB_BOX_AUX = 184;
export const WEB_BOX_LENGTH = 192;
/** Eight words of the transport. */
export const WEB_BOX_OWN = 200;
const WEB_BOX_BYTES = 264;

const WEB_BOX_HIGH = 1048576;
const WEB_BOX_LOW = 262144;

// A record: next@0 kind@8 aux@12 length@16, then the bytes.
const WEB_RECORD = 24;

export function webBoxLock(box: ptr): void {
  webMutexLock(box + WEB_BOX_MUTEX);
}

export function webBoxUnlock(box: ptr): void {
  webMutexUnlock(box + WEB_BOX_MUTEX);
}

/** One owner more: the transport's thread, or a callback in flight. */
export function webBoxKeep(box: ptr): void {
  webBoxLock(box);
  mem.writeU32(box, WEB_BOX_REFS, mem.readU32(box, WEB_BOX_REFS) + 1);
  webBoxUnlock(box);
}

function webBoxClear(box: ptr): void {
  let record = mem.readUsize(box, WEB_BOX_HEAD);
  while (record !== 0) {
    const next = mem.readUsize(record, 0);
    webFree(record);
    record = next;
  }
  mem.writeUsize(box, WEB_BOX_HEAD, 0);
  mem.writeUsize(box, WEB_BOX_TAIL, 0);
  mem.writeUsize(box, WEB_BOX_QUEUED, 0);
}

export function webBoxDrop(box: ptr): void {
  webBoxLock(box);
  const left = mem.readU32(box, WEB_BOX_REFS) - 1;
  mem.writeU32(box, WEB_BOX_REFS, left);
  webBoxUnlock(box);
  if (left !== 0) return;
  webBoxClear(box);
  webFree(mem.readUsize(box, WEB_BOX_CURRENT));
  webCondDestroy(box + WEB_BOX_COND);
  webMutexDestroy(box + WEB_BOX_MUTEX);
  timerPageFree(box, WEB_BOX_BYTES);
}

/** Room for a record of `length` bytes, to fill in place and then post. */
export function webRecordNew(kind: u32, aux: i32, length: usize): ptr {
  const record = webMalloc(WEB_RECORD + length);
  if (record === 0) return 0;
  mem.writeUsize(record, 0, 0);
  mem.writeU32(record, 8, kind);
  mem.writeI32(record, 12, aux);
  mem.writeUsize(record, 16, length);
  return record;
}

export function webRecordBytes(record: ptr): ptr {
  return record + WEB_RECORD;
}

/** A shorter read than the room that was made for it. */
export function webRecordCut(record: ptr, length: usize): void {
  mem.writeUsize(record, 16, length);
}

/** Queues the record (the box owns it now) and wakes the program. Returns 1 when the queue is above its limit. */
export function webBoxPostRecord(box: ptr, record: ptr): u32 {
  if (record === 0) return 0;
  webBoxLock(box);
  if (mem.readU32(box, WEB_BOX_CLOSED) !== 0) {
    webBoxUnlock(box);
    webFree(record);
    return 0;
  }
  const tail = mem.readUsize(box, WEB_BOX_TAIL);
  if (tail === 0) mem.writeUsize(box, WEB_BOX_HEAD, record);
  else mem.writeUsize(tail, 0, record);
  mem.writeUsize(box, WEB_BOX_TAIL, record);
  const queued = mem.readUsize(box, WEB_BOX_QUEUED) + mem.readUsize(record, 16);
  mem.writeUsize(box, WEB_BOX_QUEUED, queued);
  webBoxUnlock(box);
  webSignalTimer(mem.readUsize(box, WEB_BOX_TIMER));
  return queued > WEB_BOX_HIGH ? 1 : 0;
}

export function webBoxPost(box: ptr, kind: u32, aux: i32, bytes: ptr, length: usize): u32 {
  const record = webRecordNew(kind, aux, length);
  if (record !== 0 && length > 0) mem.copy(record + WEB_RECORD, bytes, length);
  return webBoxPostRecord(box, record);
}

/** Waits, with the box locked, for something of it to change: room, the end, or webBoxTell. */
export function webBoxWait(box: ptr): void {
  webCondWait(box + WEB_BOX_COND, box + WEB_BOX_MUTEX);
}

export function webBoxTell(box: ptr): void {
  webCondBroadcast(box + WEB_BOX_COND);
}

/** Waits in a transport's own thread until the program took enough. Returns 1 when it wants no more. */
export function webBoxWaitRoom(box: ptr): u32 {
  webBoxLock(box);
  while (mem.readU32(box, WEB_BOX_CLOSED) === 0 && mem.readUsize(box, WEB_BOX_QUEUED) > WEB_BOX_LOW) {
    webCondWait(box + WEB_BOX_COND, box + WEB_BOX_MUTEX);
  }
  const closed = mem.readU32(box, WEB_BOX_CLOSED);
  webBoxUnlock(box);
  return closed;
}

export function webBoxFull(box: ptr): u32 {
  return mem.readUsize(box, WEB_BOX_QUEUED) > WEB_BOX_HIGH ? 1 : 0;
}

// ---- the program's side, called through the C ABI ------------------------------

function ntsc_web_box_keep(box: ptr): void {
  webBoxKeep(box);
}
abi.c(ntsc_web_box_keep);

function ntsc_web_box_new(timer: usize): ptr {
  const box = timerPageAlloc(WEB_BOX_BYTES);
  if (box === 0) return 0;
  webMutexInit(box + WEB_BOX_MUTEX, 0);
  webCondInit(box + WEB_BOX_COND, 0);
  mem.writeU32(box, WEB_BOX_REFS, 1);
  mem.writeUsize(box, WEB_BOX_TIMER, timer);
  return box;
}
abi.c(ntsc_web_box_new);

/** Takes the next record off the queue: its kind, or 0. AUX and LENGTH of the box tell the rest. */
function ntsc_web_box_next(box: ptr): u32 {
  webBoxLock(box);
  const record = mem.readUsize(box, WEB_BOX_HEAD);
  if (record === 0) {
    webBoxUnlock(box);
    return 0;
  }
  const next = mem.readUsize(record, 0);
  mem.writeUsize(box, WEB_BOX_HEAD, next);
  if (next === 0) mem.writeUsize(box, WEB_BOX_TAIL, 0);
  mem.writeUsize(box, WEB_BOX_QUEUED, mem.readUsize(box, WEB_BOX_QUEUED) - mem.readUsize(record, 16));
  mem.writeUsize(box, WEB_BOX_CURRENT, record);
  mem.writeI32(box, WEB_BOX_AUX, mem.readI32(record, 12));
  mem.writeUsize(box, WEB_BOX_LENGTH, mem.readUsize(record, 16));
  webBoxUnlock(box);
  return mem.readU32(record, 8);
}
abi.c(ntsc_web_box_next);

function ntsc_web_box_aux(box: ptr): i32 {
  return mem.readI32(box, WEB_BOX_AUX);
}
abi.c(ntsc_web_box_aux);

function ntsc_web_box_length(box: ptr): usize {
  return mem.readUsize(box, WEB_BOX_LENGTH);
}
abi.c(ntsc_web_box_length);

/** The transport's own words of a box, 0 to 7. */
function ntsc_web_box_own(box: ptr, word: usize): usize {
  return mem.readUsize(box, WEB_BOX_OWN + word * 8);
}
abi.c(ntsc_web_box_own);

function ntsc_web_box_set_own(box: ptr, word: usize, value: usize): void {
  mem.writeUsize(box, WEB_BOX_OWN + word * 8, value);
}
abi.c(ntsc_web_box_set_own);

/** Copies the bytes of the taken record to `to` (0: none) and frees it. Returns 1 when a paused transport must go on. */
function ntsc_web_box_read(box: ptr, to: ptr): u32 {
  const record = mem.readUsize(box, WEB_BOX_CURRENT);
  if (to !== 0) mem.copy(to, record + WEB_RECORD, mem.readUsize(record, 16));
  mem.writeUsize(box, WEB_BOX_CURRENT, 0);
  webFree(record);
  let resume = 0;
  webBoxLock(box);
  if (mem.readUsize(box, WEB_BOX_QUEUED) <= WEB_BOX_LOW) {
    if (mem.readU32(box, WEB_BOX_PAUSED) !== 0) {
      mem.writeU32(box, WEB_BOX_PAUSED, 0);
      resume = 1;
    }
    webCondBroadcast(box + WEB_BOX_COND);
  }
  webBoxUnlock(box);
  return resume;
}
abi.c(ntsc_web_box_read);

/** The program wants nothing more: what waits is dropped, and what comes too. */
function ntsc_web_box_close(box: ptr): void {
  webBoxLock(box);
  mem.writeU32(box, WEB_BOX_CLOSED, 1);
  webBoxClear(box);
  webCondBroadcast(box + WEB_BOX_COND);
  webBoxUnlock(box);
  webBoxDrop(box);
}
abi.c(ntsc_web_box_close);
