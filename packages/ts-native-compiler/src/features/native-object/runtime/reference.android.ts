/**
 * A reference of Java: a global one, which any thread may use and which no call of Java ends. Android ends a program
 * with 51,200 of them, so kept.ts counts. The local reference that JNI answers with goes away at once.
 */
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";

const referenceSystem = foreign.lib("c"), referenceJava = foreign.table("jni", { receiver: 0 });
const envOf = referenceSystem.fn<(cell: ptr) => ptr>("ntsc_jni_env");
const ready = referenceSystem.fn<(find: ptr) => u32>("ntsc_jni_ready");
const open = referenceSystem.fn<(name: utf8, flags: i32) => ptr>("dlopen");
const symbol = referenceSystem.fn<(library: ptr, name: utf8) => ptr>("dlsym");
const malloc = referenceSystem.fn<(bytes: usize) => ptr>("malloc");
const newGlobal = referenceJava.fn<(env: ptr, object: ptr) => ptr>("NewGlobalRef");
const dropGlobal = referenceJava.fn<(env: ptr, object: ptr) => void>("DeleteGlobalRef");
const dropLocal = referenceJava.fn<(env: ptr, object: ptr) => void>("DeleteLocalRef");

const cell = malloc(8), NOW = 2;
/** The JNIEnv of this thread, asked each time: an app may load its library in one thread and run in another. */
export function javaEnv(): ptr {
  const env = envOf(cell);
  return mem.addr(env) !== 0 ? env : firstEnv();
}
// While the library loads, `JNI_OnLoad` did not run yet; Android 12 and later can be asked for the machine.
function firstEnv(): ptr {
  if (ready(symbol(open("libnativehelper.so", NOW), "JNI_GetCreatedJavaVMs")) === 0) {
    throw new Error("android: there is no Java here yet: before Android 12 the first call has to wait for the modules to start");
  }
  return envOf(cell);
}

/** The reference of a new object, from the local one of a call. */
export function ownReference(env: ptr, local: ptr): ptr {
  const reference = newGlobal(env, local);
  dropLocal(env, local);
  if (mem.addr(reference) === 0) throw new Error("android: no memory for a reference");
  return reference;
}
export function retainReference(object: ptr): ptr { return newGlobal(javaEnv(), object); }
export function releaseReference(object: ptr): void { dropGlobal(javaEnv(), object); }
export function isCounted(_object: ptr): boolean { return true; }
