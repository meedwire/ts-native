// The thread that reads a file of macOS and of iOS.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { readDescriptor } from "./read-descriptor.ts";
import { JOB_SOURCE, JOB_STATE, UNREADABLE } from "./read-job.ts";

"use raw";

const pathC = foreign.lib("c");
const pathOpen = pathC.fn<(path: ptr, flags: i32) => i32>("open");
const pathClose = pathC.fn<(file: i32) => i32>("close");
const TO_READ = 0x1000000;

export function native_file_picker_read(job: usize): usize {
  const file = pathOpen(mem.readUsize(job, JOB_SOURCE), TO_READ);
  let state = UNREADABLE;
  if (file >= 0) {
    state = readDescriptor(job, file);
    pathClose(file);
  }
  mem.writeI32(job, JOB_STATE, state);
  return 0;
}
abi.c(native_file_picker_read);
