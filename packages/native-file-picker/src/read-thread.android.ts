// The thread that opens a document of Android and reads it: who keeps the document may bring it from the network first.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u8, usize } from "native:ffi";
import { mem } from "native:mem";
import { readDescriptor } from "./read-descriptor.ts";
import { JOB_ARGS, JOB_BUFFER, JOB_CELL, JOB_CHECK, JOB_CLOSE, JOB_DOCUMENT, JOB_FD, JOB_MODE, JOB_OPEN, JOB_SOURCE, JOB_STATE, READ, UNREADABLE } from "./read-job.ts";

"use raw";

const documentC = foreign.lib("c");
const documentEnv = documentC.fn<(cell: ptr) => ptr>("ntsc_jni_env");
const documentFree = documentC.fn<(at: ptr) => void>("free");
const documentJava = foreign.table("jni", { receiver: 0 });
const documentObject = documentJava.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => ptr>("CallObjectMethodA");
const documentInt = documentJava.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => i32>("CallIntMethodA");
const documentVoid = documentJava.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => void>("CallVoidMethodA");
const documentFailed = documentJava.fn<(env: ptr) => u8>("ExceptionCheck");
const documentForget = documentJava.fn<(env: ptr) => void>("ExceptionClear");
const documentDrop = documentJava.fn<(env: ptr, reference: ptr) => void>("DeleteGlobalRef");
const documentMachine = documentJava.fn<(env: ptr, into: ptr) => i32>("GetJavaVM");
const documentTable = foreign.table("vtable", { receiver: 0 });
const documentLeave = documentTable.fn<(machine: ptr) => i32>(5);

function threw(env: ptr): i32 {
  if (documentFailed(env) === 0) return 0;
  documentForget(env);
  return 1;
}
function readDocument(job: usize, env: ptr): i32 {
  // The arguments of `openFileDescriptor(document, "r")` are in a place of their own, one after the other.
  const file = documentObject(env, mem.readPtr(job, JOB_SOURCE), mem.readPtr(job, JOB_OPEN), mem.readPtr(job, JOB_ARGS));
  if (threw(env) !== 0 || file === 0) return UNREADABLE;
  let state = UNREADABLE;
  const descriptor = documentInt(env, file, mem.readPtr(job, JOB_FD), 0);
  if (threw(env) === 0) state = readDescriptor(job, descriptor);
  // Who sends it through a pipe says here that it stopped in the middle: the end of the pipe alone looks like the end of the file.
  if (state === READ) {
    documentVoid(env, file, mem.readPtr(job, JOB_CHECK), 0);
    if (threw(env) !== 0) {
      documentFree(mem.readPtr(job, JOB_BUFFER));
      state = UNREADABLE;
    }
  }
  documentVoid(env, file, mem.readPtr(job, JOB_CLOSE), 0);
  threw(env);
  return state;
}
export function native_file_picker_read(job: usize): usize {
  const env = documentEnv(job + JOB_CELL);
  let state = UNREADABLE;
  if (env !== 0) {
    state = readDocument(job, env);
    documentDrop(env, mem.readPtr(job, JOB_SOURCE));
    documentDrop(env, mem.readPtr(job, JOB_DOCUMENT));
    documentDrop(env, mem.readPtr(job, JOB_MODE));
    // A thread that ends while Java still counts on it ends the app.
    if (documentMachine(env, job + JOB_CELL) === 0) documentLeave(mem.readPtr(job, JOB_CELL));
  }
  mem.writeI32(job, JOB_STATE, state);
  return 0;
}
abi.c(native_file_picker_read);
