/**
 * The signals of the system, for `process.on("SIGTERM", …)`: what runs when one arrives only writes its number in a pipe, and the event loop reads
 * the other end. A signal can arrive in the middle of any instruction of any thread, the collector included, so this module is in the raw lane
 * ("use raw"): nothing here allocates, and `platform.*.ts` calls it by the C ABI. macOS and Linux; `errno` and the flag of the pipe are in `signals-os.ts` of each one.
 */
import { abi, foreign } from "native:ffi";
import type { i32, isize, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { SIGNAL_PIPE_NO_WAIT, signalErrnoPlace } from "./signals-os.ts";

"use raw";

const signalLibc = foreign.lib("c");
const signalMalloc = signalLibc.fn<(size: usize) => ptr>("malloc");
const signalPipe = signalLibc.fn<(ends: ptr) => i32>("pipe");
const signalRead = signalLibc.fn<(fd: i32, to: ptr, size: usize) => isize>("read");
const signalWrite = signalLibc.fn<(fd: i32, from: ptr, size: usize) => isize>("write");
const signalFcntl = signalLibc.fn<(fd: i32, command: i32, value: i32) => i32>("fcntl", { variadicFixedArity: 2 });
// signal(3) and not sigaction(2), whose struct changes with the libc: in all of them it keeps what runs and starts the interrupted call again.
const signalAction = signalLibc.fn<(signal: i32, action: ptr) => isize>("signal");

const SIGNAL_F_SETFD = 2;
const SIGNAL_F_SETFL = 4;
const SIGNAL_FD_CLOEXEC = 1;
/** Byte `n` of the block is `n`: writing the number of a signal needs no memory of its own, so one can arrive inside another. */
const SIGNAL_NUMBERS = 128;

/** 0 until there is a pipe. */
let signalBlock = 0;
let signalReadEnd = 0;
let signalWriteEnd = 0;

function ntsc_process_signal_arrived(signal: i32): void {
  // The code it interrupted may be about to read errno.
  const place = signalErrnoPlace();
  const errno = mem.readI32(place, 0);
  signalWrite(signalWriteEnd, signalBlock + signal, 1);
  mem.writeI32(place, 0, errno);
}
abi.c(ntsc_process_signal_arrived);

/** Makes the pipe, once, and says its read end; -1 when the system has no descriptors left. The programs this one starts do not get the pipe. */
function ntsc_process_signals_open(): i32 {
  if (signalBlock !== 0) return signalReadEnd;
  const block = mem.addr(signalMalloc(SIGNAL_NUMBERS + 8));
  if (signalPipe(block) !== 0) return -1;
  const readEnd = mem.readI32(block, 0);
  const writeEnd = mem.readI32(block, 4);
  signalFcntl(readEnd, SIGNAL_F_SETFD, SIGNAL_FD_CLOEXEC);
  signalFcntl(writeEnd, SIGNAL_F_SETFD, SIGNAL_FD_CLOEXEC);
  signalFcntl(readEnd, SIGNAL_F_SETFL, SIGNAL_PIPE_NO_WAIT);
  signalFcntl(writeEnd, SIGNAL_F_SETFL, SIGNAL_PIPE_NO_WAIT);
  let number = 0;
  while (number < SIGNAL_NUMBERS) {
    mem.writeU8(block, number, number);
    number += 1;
  }
  signalWriteEnd = writeEnd;
  signalReadEnd = readEnd;
  signalBlock = block;
  return readEnd;
}
abi.c(ntsc_process_signals_open);

/** From now on `signal` goes to the pipe. 0, or -1 with errno set: the system lets nobody take SIGKILL and SIGSTOP. */
function ntsc_process_signal_take(signal: i32): i32 {
  return signalAction(signal, foreign.addressOf(ntsc_process_signal_arrived)) === -1 ? -1 : 0;
}
abi.c(ntsc_process_signal_take);

/** From now on `signal` does what the system does with it. */
function ntsc_process_signal_leave(signal: i32): void {
  signalAction(signal, 0);
}
abi.c(ntsc_process_signal_leave);

/** The number of the next signal that arrived, or 0. */
function ntsc_process_signal_next(): i32 {
  const place = signalBlock + SIGNAL_NUMBERS;
  return signalRead(signalReadEnd, place, 1) === 1 ? mem.readU8(place, 0) : 0;
}
abi.c(ntsc_process_signal_next);
