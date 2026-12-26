/**
 * What Network.framework calls on its own queue for a wire (wire.macos.ts), on
 * machine words: it makes no value of the program.
 *
 * Its callbacks are C blocks. One is written here as the compiler of C writes
 * it on the stack; the system copies it (the copy is one owner more of the box)
 * and frees the copy when it is done (one less), so a callback never finds its
 * box gone.
 */
import { abi, foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import {
  webBoxDrop, webBoxFull, webBoxKeep, webBoxLock, webBoxPost, webBoxUnlock, WEB_BOX_OWN, WEB_BOX_PAUSED,
  WEB_RAW_DATA, WEB_RAW_END, WEB_RAW_ERROR, WEB_RAW_HEAD, WEB_RAW_WRITTEN,
} from "./mailbox.ts";

"use raw";

const webWireC = foreign.lib("c");
const webWireMalloc = webWireC.fn<(size: usize) => ptr>("malloc");
const webWireFree = webWireC.fn<(address: ptr) => void>("free");

// The addresses that the program's thread looked up, in the order of wire.macos.ts.
const WEB_WIRE_ISA = 0;
const WEB_WIRE_DESCRIPTOR = 8;
const WEB_WIRE_ON_RECEIVE = 16;
const WEB_WIRE_ON_SENT = 24;
const WEB_WIRE_RECEIVE = 32;
const WEB_WIRE_SEND = 40;
const WEB_WIRE_MAP = 48;
const WEB_WIRE_RELEASE = 56;
const WEB_WIRE_CODE = 64;
const WEB_WIRE_CONTEXT = 72;
const WEB_WIRE_DATA = 80;
const WEB_WIRE_ON_STATE = 88;
const WEB_WIRE_WATCH = 96;
const WEB_WIRE_START = 104;
const WEB_WIRE_CANCEL = 112;
const WEB_WIRE_RETAIN = 120;

// A block: isa@0 flags@8 reserved@12 invoke@16 descriptor@24, and the box it has.
const WEB_BLOCK_BOX = 32;
const WEB_BLOCK_BYTES = 40;
/** BLOCK_HAS_COPY_DISPOSE */
const WEB_BLOCK_FLAGS = 33554432;

const webCallReceive = foreign.indirect<(connection: ptr, least: i32, most: i32, block: ptr) => void>();
const webCallSend = foreign.indirect<(connection: ptr, data: ptr, context: ptr, last: i32, block: ptr) => void>();
const webCallMap = foreign.indirect<(data: ptr, bytes: ptr, length: ptr) => ptr>();
const webCall1 = foreign.indirect<(object: ptr) => void>();
const webCallCode = foreign.indirect<(error: ptr) => i32>();
const webCallData = foreign.indirect<(bytes: ptr, length: usize, queue: ptr, destructor: ptr) => ptr>();
const webCallWatch = foreign.indirect<(connection: ptr, block: ptr) => void>();

let webWireTable = 0;

function ntsc_web_wire_table(table: ptr): void {
  webWireTable = table;
}
abi.c(ntsc_web_wire_table);

function webWireAt(what: usize): ptr {
  return mem.readUsize(webWireTable, what);
}

/** A block of `code` for the box, to give to the system and then free. */
function webWireBlock(code: usize, box: ptr): ptr {
  const block = webWireMalloc(WEB_BLOCK_BYTES);
  if (block === 0) return 0;
  mem.writeUsize(block, 0, webWireAt(WEB_WIRE_ISA));
  mem.writeU32(block, 8, WEB_BLOCK_FLAGS);
  mem.writeU32(block, 12, 0);
  mem.writeUsize(block, 16, webWireAt(code));
  mem.writeUsize(block, 24, webWireAt(WEB_WIRE_DESCRIPTOR));
  mem.writeUsize(block, WEB_BLOCK_BOX, box);
  return block;
}

function ntsc_web_wire_block_copy(_to: ptr, from: ptr): void {
  webBoxKeep(mem.readUsize(from, WEB_BLOCK_BOX));
}
abi.c(ntsc_web_wire_block_copy);

function ntsc_web_wire_block_dispose(block: ptr): void {
  webBoxDrop(mem.readUsize(block, WEB_BLOCK_BOX));
}
abi.c(ntsc_web_wire_block_dispose);

/** Asks for more. The copy of the block locks the box, so the connection is kept by its own count meanwhile. */
function webWireMore(box: ptr): void {
  webBoxLock(box);
  const connection = mem.readUsize(box, WEB_BOX_OWN);
  if (connection !== 0) webCall1(webWireAt(WEB_WIRE_RETAIN), connection);
  webBoxUnlock(box);
  if (connection === 0) return;
  const block = webWireBlock(WEB_WIRE_ON_RECEIVE, box);
  if (block !== 0) {
    webCallReceive(webWireAt(WEB_WIRE_RECEIVE), connection, 1, 65536, block);
    webWireFree(block);
  }
  webCall1(webWireAt(WEB_WIRE_RELEASE), connection);
}

function ntsc_web_wire_on_state(block: ptr, state: i32, error: ptr): void {
  const box = mem.readUsize(block, WEB_BLOCK_BOX);
  // nw_connection_state_ready
  if (state === 3) {
    webBoxPost(box, WEB_RAW_HEAD, 0, 0, 0);
    webWireMore(box);
    return;
  }
  // Waiting for a better network (1) or failed (4): refused, no such name, a certificate that is not valid.
  if (state === 1 || state === 4) {
    const code: i32 = error === 0 ? 0 : webCallCode(webWireAt(WEB_WIRE_CODE), error);
    webBoxPost(box, WEB_RAW_ERROR, code, 0, 0);
  }
}
abi.c(ntsc_web_wire_on_state);

function ntsc_web_wire_on_receive(block: ptr, data: ptr, _context: ptr, complete: i32, error: ptr): void {
  const box = mem.readUsize(block, WEB_BLOCK_BOX);
  if (data !== 0) {
    // The box has room of its own for the two answers; the queue runs one callback at a time.
    const map = webCallMap(webWireAt(WEB_WIRE_MAP), data, box + WEB_BOX_OWN + 8, box + WEB_BOX_OWN + 16);
    webBoxPost(box, WEB_RAW_DATA, 0, mem.readUsize(box, WEB_BOX_OWN + 8), mem.readUsize(box, WEB_BOX_OWN + 16));
    webCall1(webWireAt(WEB_WIRE_RELEASE), map);
  }
  if (error !== 0) {
    webBoxPost(box, WEB_RAW_ERROR, webCallCode(webWireAt(WEB_WIRE_CODE), error), 0, 0);
    return;
  }
  if ((complete & 1) !== 0) {
    webBoxPost(box, WEB_RAW_END, 0, 0, 0);
    return;
  }
  webBoxLock(box);
  const full = webBoxFull(box);
  if (full !== 0) mem.writeU32(box, WEB_BOX_PAUSED, 1);
  webBoxUnlock(box);
  if (full === 0) webWireMore(box);
}
abi.c(ntsc_web_wire_on_receive);

function ntsc_web_wire_on_sent(block: ptr, _error: ptr): void {
  // What went wrong comes by the state or by the receive.
  webBoxPost(mem.readUsize(block, WEB_BLOCK_BOX), WEB_RAW_WRITTEN, 0, 0, 0);
}
abi.c(ntsc_web_wire_on_sent);

// ---- the program's side --------------------------------------------------------

/** The box owns the connection from here on. */
function ntsc_web_wire_start(box: ptr, connection: ptr): void {
  mem.writeUsize(box, WEB_BOX_OWN, connection);
  const block = webWireBlock(WEB_WIRE_ON_STATE, box);
  webCallWatch(webWireAt(WEB_WIRE_WATCH), connection, block);
  webWireFree(block);
  webCall1(webWireAt(WEB_WIRE_START), connection);
}
abi.c(ntsc_web_wire_start);

function ntsc_web_wire_more(box: ptr): void {
  webWireMore(box);
}
abi.c(ntsc_web_wire_more);

/** Copies the bytes and sends them after what was sent before. */
function ntsc_web_wire_send(box: ptr, bytes: ptr, length: usize): void {
  const connection = mem.readUsize(box, WEB_BOX_OWN);
  if (connection === 0) return;
  const data = webCallData(webWireAt(WEB_WIRE_DATA), bytes, length, 0, 0);
  const block = webWireBlock(WEB_WIRE_ON_SENT, box);
  webCallSend(webWireAt(WEB_WIRE_SEND), connection, data, webWireAt(WEB_WIRE_CONTEXT), 0, block);
  webWireFree(block);
  webCall1(webWireAt(WEB_WIRE_RELEASE), data);
}
abi.c(ntsc_web_wire_send);

function ntsc_web_wire_shut(box: ptr): void {
  webBoxLock(box);
  const connection = mem.readUsize(box, WEB_BOX_OWN);
  mem.writeUsize(box, WEB_BOX_OWN, 0);
  webBoxUnlock(box);
  if (connection === 0) return;
  webCall1(webWireAt(WEB_WIRE_CANCEL), connection);
  // A connection is an object of the system too.
  webCall1(webWireAt(WEB_WIRE_RELEASE), connection);
}
abi.c(ntsc_web_wire_shut);
