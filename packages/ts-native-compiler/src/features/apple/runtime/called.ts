// What Objective-C calls, in whatever thread it is in. It makes no value: in a thread that is not the one of the program it would race the
// collector. There, what nobody waits for goes to the main thread, and what somebody waits for ends the program with the reason.
import { abi, foreign } from "native:ffi";
import type { i32, u8, usize } from "native:ffi";
import { mem } from "native:mem";

"use raw";

const calledC = foreign.lib("c");
const calledMain = calledC.fn<() => i32>("pthread_main_np");
const calledRoom = calledC.fn<(bytes: usize) => usize>("malloc");
const calledBack = calledC.fn<(at: usize) => void>("free");
const calledClass = calledC.fn<(object: usize) => usize>("object_getClass");
const calledKnows = calledC.fn<(kind: usize, name: usize) => u8>("class_respondsToSelector");
const calledCode = calledC.fn<(kind: usize, name: usize) => usize>("class_getMethodImplementation");
const calledSend = calledC.fn<(to: usize, name: usize) => usize>("objc_msgSend");
const calledRetain = calledC.fn<(object: usize) => usize>("objc_retain");
const calledRelease = calledC.fn<(object: usize) => void>("objc_release");
const calledCopy = calledC.fn<(block: usize) => usize>("objc_retainBlock");
const calledLater = calledC.fn<(queue: usize, given: usize, run: usize) => void>("dispatch_async_f");
const calledLock = calledC.fn<(lock: usize) => void>("os_unfair_lock_lock");
const calledUnlock = calledC.fn<(lock: usize) => void>("os_unfair_lock_unlock");
const calledWrite = calledC.fn<(file: i32, text: usize, length: usize) => usize>("write");
const calledAbort = calledC.fn<() => void>("abort");
const calledSet = calledC.fn<(to: usize, name: usize, value: usize) => usize>("objc_msgSend");
const calledKept = calledC.fn<(object: usize, key: usize) => usize>("objc_getAssociatedObject");
const calledSuper = foreign.indirect<(self: usize, name: usize, given: usize) => usize>();
const calledDo = foreign.indirect<(what: usize, given: usize) => void>();

/** The page that `listener.ts` fills once: what is here cannot look for a name. */
export const PAGE_QUEUE = 0, PAGE_BASE = 8, PAGE_CALL = 16, PAGE_BLOCK = 24, PAGE_LATER_CALL = 32, PAGE_LATER_BLOCK = 40, PAGE_KEEP = 48, PAGE_SHAPE = 56, PAGE_LENGTH = 64;
export const PAGE_WAITS = 72, PAGE_WAITS_LENGTH = 80, PAGE_LOCK = 88, PAGE_GONE = 96, PAGE_ASKED = 104, PAGE_NAMED = 112, PAGE_RUN = 120, PAGE = 128;
/**
 * An object: where its table is, after its class. The table: the number of the functions, the page, how many methods, the class of the system
 * under the one of the program, whether the program answers now, and of each method its name, its types and the name that the one of the
 * system has there (0 = none).
 */
export const OBJECT_TABLE = 8, TABLE_ID = 0, TABLE_PAGE = 8, TABLE_COUNT = 16, TABLE_BASE = 24, TABLE_ANSWERS = 32, TABLE = 40, TABLE_ROW = 24;
/** A block: the five words of every block, the number of the function and the page. */
export const BLOCK_CODE = 16, BLOCK_ABOUT = 24, BLOCK_ID = 32, BLOCK_PAGE = 40, BLOCK = 48;
/** What one call of a block has: the answer, the block with what each argument is while it waits for the main thread, and the arguments. */
export const ROOM_BLOCK = 0, ROOM_KINDS = 8, ROOM_GIVEN = 16;

function calledGone(page: usize, id: usize): void {
  const one = calledRoom(16);
  mem.writeUsize(one, 0, id);
  calledLock(page + PAGE_LOCK);
  mem.writeUsize(one, 8, mem.readUsize(page, PAGE_GONE));
  mem.writeUsize(page, PAGE_GONE, one);
  calledUnlock(page + PAGE_LOCK);
}
function calledWaits(page: usize): void {
  calledWrite(2, mem.readUsize(page, PAGE_WAITS), mem.readUsize(page, PAGE_WAITS_LENGTH));
  calledAbort();
}
function calledRow(table: usize, name: usize): usize {
  const end = table + TABLE + mem.readUsize(table, TABLE_COUNT) * TABLE_ROW;
  for (let row = table + TABLE; row < end; row += TABLE_ROW) if (mem.readUsize(row, 0) === name) return row;
  return 0;
}

export function ntscCalledResponds(self: usize, _name: usize, about: usize): u8 {
  if (calledRow(mem.readUsize(self, OBJECT_TABLE), about) !== 0) return 1;
  return calledKnows(calledClass(self), about);
}
abi.c(ntscCalledResponds);
export function ntscCalledShape(self: usize, name: usize, about: usize): usize {
  const table = mem.readUsize(self, OBJECT_TABLE), row = calledRow(table, about);
  if (row !== 0) return mem.readUsize(row, 8);
  return calledSuper(calledCode(mem.readUsize(mem.readUsize(table, TABLE_PAGE), PAGE_BASE), name), self, name, about);
}
abi.c(ntscCalledShape);
export function ntscCalledForward(self: usize, _name: usize, call: usize): void { calledOn(mem.readUsize(self, OBJECT_TABLE), call); }
abi.c(ntscCalledForward);
function calledOn(table: usize, call: usize): void {
  const page = mem.readUsize(table, TABLE_PAGE);
  if (calledMain() !== 0) {
    calledDo(mem.readUsize(page, PAGE_CALL), table, call);
    return;
  }
  if (calledSend(calledSend(call, mem.readUsize(page, PAGE_SHAPE)), mem.readUsize(page, PAGE_LENGTH)) !== 0) calledWaits(page);
  calledSend(call, mem.readUsize(page, PAGE_KEEP));
  const job = calledRoom(16);
  mem.writeUsize(job, 0, calledRetain(call));
  mem.writeUsize(job, 8, table);
  calledLater(mem.readUsize(page, PAGE_QUEUE), job, mem.readUsize(page, PAGE_LATER_CALL));
}
// Of a class of the system with methods of the program. Its table is kept by the names of these two methods, which are what the system calls them by.
export function ntscCalledForwardOver(self: usize, name: usize, call: usize): void {
  const table = calledKept(self, name);
  if (table === 0) return;
  if (mem.readUsize(table, TABLE_ANSWERS) !== 0) { calledOn(table, call); return; }
  const page = mem.readUsize(table, TABLE_PAGE);
  // While the object is made, and while it goes, it is only of the system.
  const row = calledRow(table, calledSend(call, mem.readUsize(page, PAGE_ASKED)));
  if (row === 0 || mem.readUsize(row, 16) === 0) return;
  calledSet(call, mem.readUsize(page, PAGE_NAMED), mem.readUsize(row, 16));
  calledSend(call, mem.readUsize(page, PAGE_RUN));
}
abi.c(ntscCalledForwardOver);
export function ntscCalledEndOver(self: usize, name: usize): void {
  const table = calledKept(self, name), page = mem.readUsize(table, TABLE_PAGE);
  mem.writeUsize(table, TABLE_ANSWERS, 0);
  calledSuper(calledCode(mem.readUsize(table, TABLE_BASE), name), self, name, 0);
  calledGone(page, mem.readUsize(table, TABLE_ID));
  calledBack(table);
}
abi.c(ntscCalledEndOver);
export function ntscCalledLaterCall(job: usize): void {
  const call = mem.readUsize(job, 0), table = mem.readUsize(job, 8);
  calledBack(job);
  // The call holds the object, which has the table.
  calledDo(mem.readUsize(mem.readUsize(table, TABLE_PAGE), PAGE_CALL), table, call);
  calledRelease(call);
}
abi.c(ntscCalledLaterCall);
export function ntscCalledEnd(self: usize, name: usize): void {
  const table = mem.readUsize(self, OBJECT_TABLE), page = mem.readUsize(table, TABLE_PAGE);
  calledGone(page, mem.readUsize(table, TABLE_ID));
  calledBack(table);
  calledSuper(calledCode(mem.readUsize(page, PAGE_BASE), name), self, name, 0);
}
abi.c(ntscCalledEnd);

export function ntscCalledBlockCopy(_to: usize, _from: usize): void {}
abi.c(ntscCalledBlockCopy);
export function ntscCalledBlockEnd(block: usize): void { calledGone(mem.readUsize(block, BLOCK_PAGE), mem.readUsize(block, BLOCK_ID)); }
abi.c(ntscCalledBlockEnd);
export function calledRoomOf(bytes: usize): usize { return calledRoom(bytes); }
export function calledRoomBack(room: usize): void { calledBack(room); }
/** KINDS: two bits for each word of the arguments, 1 = an object, 2 = a block. WAITS: somebody needs what it does before going on. Returns 1 when it ran, and the room is of the caller. */
export function calledBlock(block: usize, room: usize, kinds: usize, waits: i32): i32 {
  const page = mem.readUsize(block, BLOCK_PAGE);
  if (calledMain() !== 0) {
    calledDo(mem.readUsize(page, PAGE_BLOCK), mem.readUsize(block, BLOCK_ID), room);
    return 1;
  }
  if (waits !== 0) calledWaits(page);
  mem.writeUsize(room, ROOM_BLOCK, calledCopy(block));
  mem.writeUsize(room, ROOM_KINDS, kinds);
  let at = room + ROOM_GIVEN;
  for (let left = kinds; left !== 0; left = left >>> 2) {
    if ((left & 3) === 1) calledRetain(mem.readUsize(at, 0));
    if ((left & 3) === 2) mem.writeUsize(at, 0, calledCopy(mem.readUsize(at, 0)));
    at += 8;
  }
  calledLater(mem.readUsize(page, PAGE_QUEUE), room, mem.readUsize(page, PAGE_LATER_BLOCK));
  return 0;
}
export function ntscCalledLaterBlock(room: usize): void {
  const block = mem.readUsize(room, ROOM_BLOCK), kinds = mem.readUsize(room, ROOM_KINDS);
  calledDo(mem.readUsize(mem.readUsize(block, BLOCK_PAGE), PAGE_BLOCK), mem.readUsize(block, BLOCK_ID), room);
  let at = room + ROOM_GIVEN;
  for (let left = kinds; left !== 0; left = left >>> 2) {
    if ((left & 3) !== 0) calledRelease(mem.readUsize(at, 0));
    at += 8;
  }
  calledRelease(block);
  calledBack(room);
}
abi.c(ntscCalledLaterBlock);
