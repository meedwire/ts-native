// The other thread of native_object_java.ts: it gives back what it was given, with a JNIEnv of its own.
import { abi, foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { mem } from "native:mem";

"use raw";

const threadSystem = foreign.lib("c");
const threadEnv = threadSystem.fn<(cell: ptr) => ptr>("ntsc_jni_env");
const threadJava = foreign.table("vtable", { receiver: 0 });
const threadDrop = threadJava.fn<(env: ptr, object: ptr) => void>(22);

// `batch` is: a cell for the JNIEnv, how many references, and the references.
export function java_thread_give_back(batch: ptr): usize {
  const env = threadEnv(batch);
  const count = mem.readUsize(batch, 8);
  let i = 0;
  while (i < count) {
    threadDrop(env, mem.readUsize(batch, 16 + i * 8));
    i = i + 1;
  }
  return 0;
}
abi.c(java_thread_give_back);
