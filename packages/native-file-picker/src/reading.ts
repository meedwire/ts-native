// The side of the program of a reading: it starts the thread, asks it now and then, and brings the bytes to the heap a little at a time, so
// that the frames go on meanwhile.
import { foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { broughtIn, pause } from "./bring.ts";
import { FilePickerError } from "./pick.ts";
import { JOB, JOB_BUFFER, JOB_LENGTH, JOB_MOST, JOB_ROOM, JOB_STATE, JOB_THREAD, LEAST_ROOM, OVER, READ, RUNNING, UNREADABLE } from "./read-job.ts";

const readingC = foreign.lib("c");
const readingMake = readingC.fn<(count: usize, size: usize) => ptr>("calloc");
const readingFree = readingC.fn<(at: ptr) => void>("free");
const readingStart = readingC.fn<(thread: ptr, attributes: ptr, run: ptr, job: ptr) => i32>("pthread_create");
const readingEnd = readingC.fn<(thread: ptr, answer: ptr) => i32>("pthread_join");

/** `fill` writes what is read in the job, and answers what to free at the end. `run` is the thread, which gets the job. */
export async function readInThread(run: ptr, size: number | null, most: number, fill: (job: number) => number): Promise<Uint8Array | null> {
  const job = mem.addr(readingMake(1, JOB));
  if (job === 0) throw new FilePickerError("unreadable");
  mem.writeUsize(job, JOB_MOST, most);
  mem.writeUsize(job, JOB_ROOM, Math.max(LEAST_ROOM, (size ?? 0) + 1));
  const extra = fill(job);
  if (readingStart(job + JOB_THREAD, 0, run, job) !== 0) mem.writeI32(job, JOB_STATE, UNREADABLE);
  else {
    while (mem.readI32(job, JOB_STATE) === RUNNING) await pause(8);
    readingEnd(mem.readUsize(job, JOB_THREAD), 0);
  }
  const state = mem.readI32(job, JOB_STATE), length = mem.readUsize(job, JOB_LENGTH), buffer = mem.readUsize(job, JOB_BUFFER);
  readingFree(extra);
  readingFree(job);
  if (state === OVER) return null;
  if (state !== READ) throw new FilePickerError("unreadable");
  try { return await broughtIn(buffer, length); } finally { readingFree(buffer); }
}
