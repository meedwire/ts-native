/**
 * A file read whole in a thread of the system, for `readFile` with a callback.
 * Nothing here allocates in the program's heap: the bytes go to the room the
 * program gives, and what does not fit in it to memory of the system. The job's
 * timer (native:timers) wakes the program, as in the network threads of features/web.
 */
import { abi, foreign } from "native:ffi";
import type { i32, isize, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import "../../timers/runtime/signal.ts";

"use raw";

const fsReadC = foreign.lib("c");
const fsReadMalloc = fsReadC.fn<(size: usize) => ptr>("malloc");
const fsReadRealloc = fsReadC.fn<(address: ptr, size: usize) => ptr>("realloc");
const fsReadFree = fsReadC.fn<(address: ptr) => void>("free");
const fsReadOpen = fsReadC.fn<(path: ptr, flags: i32, mode: i32) => i32>("open", { variadicFixedArity: 2 });
const fsReadClose = fsReadC.fn<(fd: i32) => i32>("close");
const fsReadBytes = fsReadC.fn<(fd: i32, to: ptr, size: usize) => isize>("read");
const fsReadCreate = fsReadC.fn<(thread: ptr, attributes: ptr, start: ptr, argument: ptr) => i32>("pthread_create");
const fsReadDetach = fsReadC.fn<(thread: usize) => i32>("pthread_detach");
const fsReadSignal = fsReadC.fn<(timer: usize) => void>("ntsc_timer_signal");
/** Of read-thread.<platform>.ts. */
const fsReadErrno = fsReadC.fn<() => i32>("ntsc_fs_read_errno");

// A comparison of raw words has a sign only where the type of the variable is written.

// A job: its words, then the path with its NUL.
const JOB_FD = 0; // -1: the path is opened
const JOB_FLAGS = 4;
const JOB_ERRNO = 8;
const JOB_DONE = 12;
const JOB_TIMER = 16;
const JOB_BYTES = 24;
const JOB_LENGTH = 32;
const JOB_THREAD = 40;
const JOB_OPENED = 48;
const JOB_ROOM = 56;
const JOB_SIZE = 64;
const JOB_FILLED = 72;
const JOB_PATH = 80;

const FIRST_ROOM = 65536;
// Darwin refuses a read of 2 GB or more.
const MOST_AT_ONCE = 1073741824;
const EINTR = 4;
const ENOMEM = 12;

/** Reads until the end; returns the errno, or 0. The bytes that did not fit in the program's room are the job's to free. */
function fsReadAll(job: ptr, fd: i32): i32 {
  let bytes = mem.readUsize(job, JOB_ROOM);
  let room = mem.readUsize(job, JOB_SIZE);
  let length = 0;
  while (true) {
    if (length === room) {
      if (mem.readUsize(job, JOB_BYTES) === 0) {
        mem.writeUsize(job, JOB_FILLED, length);
        length = 0;
        room = FIRST_ROOM;
        bytes = fsReadMalloc(room);
      } else {
        room = room * 2;
        bytes = fsReadRealloc(bytes, room);
      }
      if (bytes === 0) return ENOMEM;
      mem.writeUsize(job, JOB_BYTES, bytes);
    }
    const wanted = room - length > MOST_AT_ONCE ? MOST_AT_ONCE : room - length;
    const count: isize = fsReadBytes(fd, bytes + length, wanted);
    if (count === 0) break;
    if (count > 0) {
      length = length + count;
    } else {
      const failed = fsReadErrno();
      if (failed !== EINTR) return failed;
    }
  }
  mem.writeUsize(job, mem.readUsize(job, JOB_BYTES) === 0 ? JOB_FILLED : JOB_LENGTH, length);
  return 0;
}

function fsReadRun(job: ptr): void {
  const given: i32 = mem.readI32(job, JOB_FD);
  // Through memory: the word C gives back has the sign in its low half only.
  if (given < 0) mem.writeI32(job, JOB_FD, fsReadOpen(job + JOB_PATH, mem.readI32(job, JOB_FLAGS), 438));
  const fd: i32 = mem.readI32(job, JOB_FD);
  if (fd < 0) {
    mem.writeI32(job, JOB_ERRNO, fsReadErrno());
  } else {
    mem.writeI32(job, JOB_OPENED, 1);
    mem.writeI32(job, JOB_ERRNO, fsReadAll(job, fd));
    if (given < 0) fsReadClose(fd);
  }
  mem.writeI32(job, JOB_DONE, 1);
  // The program may free the job as soon as it wakes: nothing of it is read after this. The lock of the timers orders the words above.
  fsReadSignal(mem.readUsize(job, JOB_TIMER));
}

function ntsc_fs_read_main(job: ptr): ptr {
  fsReadRun(job);
  return 0;
}
abi.c(ntsc_fs_read_main);

// ---- the program's side, called through the C ABI ------------------------------

/** A job with room for the path, which the caller writes at ntsc_fs_read_path; 0 when there is no memory. */
function ntsc_fs_read_new(fd: i32, flags: i32, timer: usize, room: ptr, size: usize, pathBytes: usize): ptr {
  const job = fsReadMalloc(JOB_PATH + pathBytes + 1);
  if (job === 0) return 0;
  mem.writeI32(job, JOB_FD, fd);
  mem.writeI32(job, JOB_FLAGS, flags);
  mem.writeI32(job, JOB_ERRNO, 0);
  mem.writeI32(job, JOB_DONE, 0);
  mem.writeUsize(job, JOB_TIMER, timer);
  mem.writeUsize(job, JOB_ROOM, room);
  mem.writeUsize(job, JOB_SIZE, size);
  mem.writeUsize(job, JOB_FILLED, 0);
  mem.writeUsize(job, JOB_BYTES, 0);
  mem.writeUsize(job, JOB_LENGTH, 0);
  mem.writeI32(job, JOB_OPENED, 0);
  mem.writeU8(job, JOB_PATH + pathBytes, 0);
  return job;
}
abi.c(ntsc_fs_read_new);

function ntsc_fs_read_path(job: ptr): ptr {
  return job + JOB_PATH;
}
abi.c(ntsc_fs_read_path);

/** Without a thread to give, the file is read here. */
function ntsc_fs_read_start(job: ptr): void {
  if (fsReadCreate(job + JOB_THREAD, 0, foreign.addressOf(ntsc_fs_read_main), job) === 0) fsReadDetach(mem.readUsize(job, JOB_THREAD));
  else fsReadRun(job);
}
abi.c(ntsc_fs_read_start);

function ntsc_fs_read_done(job: ptr): i32 {
  return mem.readI32(job, JOB_DONE);
}
abi.c(ntsc_fs_read_done);

function ntsc_fs_read_failed(job: ptr): i32 {
  return mem.readI32(job, JOB_ERRNO);
}
abi.c(ntsc_fs_read_failed);

function ntsc_fs_read_opened(job: ptr): i32 {
  return mem.readI32(job, JOB_OPENED);
}
abi.c(ntsc_fs_read_opened);

function ntsc_fs_read_filled(job: ptr): usize {
  return mem.readUsize(job, JOB_FILLED);
}
abi.c(ntsc_fs_read_filled);

function ntsc_fs_read_bytes(job: ptr): ptr {
  return mem.readUsize(job, JOB_BYTES);
}
abi.c(ntsc_fs_read_bytes);

function ntsc_fs_read_length(job: ptr): usize {
  return mem.readUsize(job, JOB_LENGTH);
}
abi.c(ntsc_fs_read_length);

function ntsc_fs_read_free(job: ptr): void {
  fsReadFree(mem.readUsize(job, JOB_BYTES));
  fsReadFree(job);
}
abi.c(ntsc_fs_read_free);
