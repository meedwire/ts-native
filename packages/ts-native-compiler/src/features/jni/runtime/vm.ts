/**
 * The Java machine of an Android process, and the JNIEnv of the thread that asks. Every runtime of the compiler that
 * calls Java imports this file, so a library has one `JNI_OnLoad`.
 */
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";

"use raw";

const jniC = foreign.lib("c");
const jniMalloc = jniC.fn<(size: usize) => ptr>("malloc");
const jniFree = jniC.fn<(address: ptr) => void>("free");

// JavaVM is, as COM's objects, a pointer to a table of functions.
const jniMachine = foreign.table("vtable", { receiver: 0 });
const jniMachineAttach = jniMachine.fn<(vm: ptr, env: ptr, options: ptr) => i32>(4);
const jniMachineDetach = jniMachine.fn<(vm: ptr) => i32>(5);
const jniMachineEnv = jniMachine.fn<(vm: ptr, env: ptr, version: i32) => i32>(6);
const jniFindMachines = foreign.indirect<(to: ptr, room: i32, count: ptr) => i32>();

const JNI_VERSION = 0x00010006;
let jniVm = 0;

/** The system calls this when it loads the library, after the first turn of the program. */
function JNI_OnLoad(vm: ptr, _reserved: ptr): i32 {
  jniVm = vm;
  return JNI_VERSION;
}
abi.c(JNI_OnLoad);

function jniEnv(cell: ptr): ptr {
  if (jniVm === 0) return 0;
  if (jniMachineEnv(jniVm, cell, JNI_VERSION) !== 0 && jniMachineAttach(jniVm, cell, 0) !== 0) return 0;
  return mem.readUsize(cell, 0);
}
/** The JNIEnv of this thread, written in `cell`, 8 bytes that no other thread uses meanwhile. 0 without a machine. */
function ntsc_jni_env(cell: ptr): ptr { return jniEnv(cell); }
abi.c(ntsc_jni_env);

/** Whether there is a machine. `find` is JNI_GetCreatedJavaVMs, for the first turn of the program, which Android 12 and later answer. */
export function jniReady(find: ptr): u32 {
  if (jniVm !== 0) return 1;
  if (find === 0) return 0;
  const cell = jniMalloc(16);
  if (cell === 0) return 0;
  mem.writeUsize(cell, 0, 0);
  if (jniFindMachines(find, cell, 1, cell + 8) === 0) jniVm = mem.readUsize(cell, 0);
  jniFree(cell);
  return jniVm === 0 ? 0 : 1;
}
function ntsc_jni_ready(find: ptr): u32 { return jniReady(find); }
abi.c(ntsc_jni_ready);

/** For the threads that the runtime starts itself. */
export function jniThreadEnv(): ptr {
  const cell = jniMalloc(8);
  if (cell === 0) return 0;
  const env = jniEnv(cell);
  jniFree(cell);
  return env;
}
export function jniThreadEnd(): void { jniMachineDetach(jniVm); }
