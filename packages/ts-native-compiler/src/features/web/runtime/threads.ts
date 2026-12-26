/**
 * For the transports that wait in threads of their own (Android and Windows):
 * a thread that owns its box, and the records the program leaves in it to be
 * sent, which one of those threads takes.
 */
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import {
  webBoxDrop, webBoxKeep, webBoxLock, webBoxTell, webBoxUnlock, webBoxWait, webRecordBytes, webRecordNew, WEB_BOX_CLOSED, WEB_BOX_OWN,
} from "./mailbox.ts";

"use raw";

const webThreadC = foreign.lib("c");
const webThreadMalloc = webThreadC.fn<(size: usize) => ptr>("malloc");
const webThreadFree = webThreadC.fn<(address: ptr) => void>("free");
const webThreadCreate = webThreadC.fn<(thread: ptr, attributes: ptr, start: ptr, argument: ptr) => i32>("pthread_create");
const webThreadDetach = webThreadC.fn<(thread: usize) => i32>("pthread_detach");

// The last two of the transport's words: the first and the last record to send.
const WEB_OUT_HEAD = 48;
const WEB_OUT_TAIL = 56;

/** Runs `code(box)` in a thread, which must drop the box at its end. Returns 0 when there is no thread. */
export function webThreadStart(code: ptr, box: ptr): u32 {
  const slot = webThreadMalloc(8);
  if (slot === 0) return 0;
  webBoxKeep(box);
  const failed = webThreadCreate(slot, 0, code, box);
  if (failed === 0) webThreadDetach(mem.readUsize(slot, 0));
  else webBoxDrop(box);
  webThreadFree(slot);
  return failed === 0 ? 1 : 0;
}

/** Takes a word of the transport's and leaves 0: only one thread frees what it was. */
export function webOwnTake(box: ptr, word: usize): usize {
  webBoxLock(box);
  const held = mem.readUsize(box, WEB_BOX_OWN + word);
  mem.writeUsize(box, WEB_BOX_OWN + word, 0);
  webBoxUnlock(box);
  return held;
}

/** Puts `next` in the word if it still has something, and returns what it had; 0 when the program already took it. */
export function webOwnSwap(box: ptr, word: usize, next: usize): usize {
  webBoxLock(box);
  const held = mem.readUsize(box, WEB_BOX_OWN + word);
  if (held !== 0) mem.writeUsize(box, WEB_BOX_OWN + word, next);
  webBoxUnlock(box);
  return held;
}

/** Waits for the next record to send; 0 when the program is done with the box. The caller frees it. */
export function webOutNext(box: ptr): ptr {
  webBoxLock(box);
  while (mem.readUsize(box, WEB_BOX_OWN + WEB_OUT_HEAD) === 0 && mem.readU32(box, WEB_BOX_CLOSED) === 0) webBoxWait(box);
  const record = mem.readU32(box, WEB_BOX_CLOSED) !== 0 ? 0 : mem.readUsize(box, WEB_BOX_OWN + WEB_OUT_HEAD);
  if (record !== 0) {
    const next = mem.readUsize(record, 0);
    mem.writeUsize(box, WEB_BOX_OWN + WEB_OUT_HEAD, next);
    if (next === 0) mem.writeUsize(box, WEB_BOX_OWN + WEB_OUT_TAIL, 0);
  }
  webBoxUnlock(box);
  return record;
}

/** Frees what was not sent. */
export function webOutClear(box: ptr): void {
  let record = webOwnTake(box, WEB_OUT_HEAD);
  webOwnTake(box, WEB_OUT_TAIL);
  while (record !== 0) {
    const next = mem.readUsize(record, 0);
    webThreadFree(record);
    record = next;
  }
}

/** The program leaves bytes to be sent. */
function ntsc_web_out(box: ptr, kind: u32, aux: i32, bytes: ptr, length: usize): void {
  const record = webRecordNew(kind, aux, length);
  if (record === 0) return;
  if (length > 0) mem.copy(webRecordBytes(record), bytes, length);
  webBoxLock(box);
  const tail = mem.readUsize(box, WEB_BOX_OWN + WEB_OUT_TAIL);
  if (tail === 0) mem.writeUsize(box, WEB_BOX_OWN + WEB_OUT_HEAD, record);
  else mem.writeUsize(tail, 0, record);
  mem.writeUsize(box, WEB_BOX_OWN + WEB_OUT_TAIL, record);
  webBoxUnlock(box);
  webBoxTell(box);
}
abi.c(ntsc_web_out);
