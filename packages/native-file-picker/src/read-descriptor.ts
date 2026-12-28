// Reads an open file of macOS or Android to its end, in the thread that calls. It makes no value: it would race the collector.
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { CHUNK, JOB_BUFFER, JOB_LENGTH, JOB_MOST, JOB_ROOM, OVER, READ, UNREADABLE } from "./read-job.ts";

"use raw";

const pickedC = foreign.lib("c");
// Never more than CHUNK, so its answer fits in 32 bits.
const pickedRead = pickedC.fn<(file: i32, into: ptr, bytes: usize) => i32>("read");
const pickedMalloc = pickedC.fn<(bytes: usize) => ptr>("malloc");
const pickedRealloc = pickedC.fn<(at: ptr, bytes: usize) => ptr>("realloc");
const pickedFree = pickedC.fn<(at: ptr) => void>("free");

/** What became of it. The buffer is there only when it was read. */
export function readDescriptor(job: usize, file: i32): i32 {
  const most = mem.readUsize(job, JOB_MOST);
  let room = mem.readUsize(job, JOB_ROOM), length = 0, buffer = pickedMalloc(room);
  if (buffer === 0) return UNREADABLE;
  let isMore = 1;
  while (isMore !== 0) {
    if (length === room) {
      room = room * 2;
      const larger = pickedRealloc(buffer, room);
      if (larger === 0) {
        pickedFree(buffer);
        return UNREADABLE;
      }
      buffer = larger;
    }
    const left = room - length;
    // A constant: a variable that began as a number is compared without its sign here.
    const got = pickedRead(file, buffer + length, left < CHUNK ? left : CHUNK);
    if (got < 0) {
      pickedFree(buffer);
      return UNREADABLE;
    }
    length = length + got;
    if (length > most) {
      pickedFree(buffer);
      return OVER;
    }
    isMore = got;
  }
  mem.writeUsize(job, JOB_LENGTH, length);
  mem.writeUsize(job, JOB_BUFFER, buffer);
  return READ;
}
