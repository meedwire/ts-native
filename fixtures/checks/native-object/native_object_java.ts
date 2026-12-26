// Objects of Java, each held by a global reference: Android ends a program with 51,200 of them, and every case here makes 100,000.
// Runs on a device: bun scripts/android/run-on-art.ts fixtures/checks/native-object/native_object_java.ts --serial=<device>
import { console } from "native:console";
import { abi, foreign } from "native:ffi";
import type { i32, isize, ptr, u8, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { java_thread_give_back } from "./java_thread.ts";
import { NativeObject } from "../../../packages/ts-native-compiler/src/features/native-object/runtime/object.ts";
import { javaEnv, ownReference, retainReference } from "../../../packages/ts-native-compiler/src/features/native-object/runtime/reference.ts";

const jni = foreign.table("jni", { receiver: 0 }), c = foreign.lib("c");
const findClass = jni.fn<(env: ptr, name: utf8) => ptr>("FindClass");
const methodOf = jni.fn<(env: ptr, kind: ptr, name: utf8, signature: utf8) => ptr>("GetMethodID");
const staticOf = jni.fn<(env: ptr, kind: ptr, name: utf8, signature: utf8) => ptr>("GetStaticMethodID");
const newObject = jni.fn<(env: ptr, kind: ptr, method: ptr, values: ptr) => ptr>("NewObjectA");
const askObject = jni.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => ptr>("CallObjectMethodA");
const askLong = jni.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => isize>("CallLongMethodA");
const askTruth = jni.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => u8>("CallBooleanMethodA");
const run = jni.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => void>("CallVoidMethodA");
const askStatic = jni.fn<(env: ptr, kind: ptr, method: ptr, values: ptr) => ptr>("CallStaticObjectMethodA");
const askStaticLong = jni.fn<(env: ptr, kind: ptr, method: ptr, values: ptr) => isize>("CallStaticLongMethodA");
const thrown = jni.fn<(env: ptr) => u8>("ExceptionCheck");
const forget = jni.fn<(env: ptr) => void>("ExceptionClear");
const collect = c.fn<() => usize>("ntsc_gc_collect");
const room = c.fn<(bytes: usize) => ptr>("malloc");
const values = room(64);

function classNamed(name: string): ptr { const env = javaEnv(); return ownReference(env, findClass(env, name)); }

// A class that nothing else here makes: how many are alive says how many references were not given back.
const COUNTED = classNamed("java/util/zip/CRC32"), LIST = classNamed("java/util/ArrayList");
const COUNTED_NEW = methodOf(javaEnv(), COUNTED, "<init>", "()V"), VALUE = methodOf(javaEnv(), COUNTED, "getValue", "()J");
const LIST_NEW = methodOf(javaEnv(), LIST, "<init>", "()V"), ADD = methodOf(javaEnv(), LIST, "add", "(Ljava/lang/Object;)Z");
const GET = methodOf(javaEnv(), LIST, "get", "(I)Ljava/lang/Object;"), CLEAR = methodOf(javaEnv(), LIST, "clear", "()V");
const DEBUG = classNamed("dalvik/system/VMDebug"), ALIVE = staticOf(javaEnv(), DEBUG, "countInstancesOfClass", "(Ljava/lang/Class;Z)J");
const RUNTIME = classNamed("java/lang/Runtime"), SHARED = staticOf(javaEnv(), RUNTIME, "getRuntime", "()Ljava/lang/Runtime;");
const GC = methodOf(javaEnv(), RUNTIME, "gc", "()V");

// Written by hand as the compiler generates them.
function made(env: ptr, local: ptr): ptr {
  if (thrown(env) !== 0) { forget(env); throw new Error("java"); }
  return ownReference(env, local);
}
class Sum extends NativeObject {
  static make(): Sum { const env = javaEnv(); return new Sum(made(env, newObject(env, COUNTED, COUNTED_NEW, values))); }
  get value(): number { return askLong(javaEnv(), this.nativeReference, VALUE, values); }
}
class Room extends NativeObject {
  static make(): Room { const env = javaEnv(); return new Room(made(env, newObject(env, LIST, LIST_NEW, values))); }
  add(sum: Sum): boolean { mem.writePtr(values, 0, sum.nativeReference); return askTruth(javaEnv(), this.nativeReference, ADD, values) !== 0; }
  get(index: number): Sum { mem.writeUsize(values, 0, index); const env = javaEnv(); return new Sum(made(env, askObject(env, this.nativeReference, GET, values))); }
  clear(): void { run(javaEnv(), this.nativeReference, CLEAR, values); }
}
class Machine extends NativeObject {
  static shared(): Machine { const env = javaEnv(); return new Machine(made(env, askStatic(env, RUNTIME, SHARED, values))); }
  collect(): void { run(javaEnv(), this.nativeReference, GC, values); }
}
function alive(): number {
  Machine.shared().collect();
  mem.writePtr(values, 0, COUNTED);
  mem.writeUsize(values, 8, 0);
  return askStaticLong(javaEnv(), DEBUG, ALIVE, values);
}

class Owner { constructor(readonly sum: Sum) {} }
let owner: Owner | null = null, sums: Sum[] = [];
const N = 100000, SEEN = 16;
let failed = 0;
function overwrite(depth: number): number { return depth === 0 ? 0 : 1 + overwrite(depth - 1); }
function check(name: string, work: () => void, seen: number = 0): void {
  const before = alive();
  work();
  if (seen !== 0) { overwrite(64); collect(); make(); }
  const left = alive() - before;
  console.log(left <= seen ? "ok" : "FAIL", name, left);
  if (left > seen) failed += 1;
}
function throwing(): number {
  const sum = Sum.make();
  if (sum.value === 0) throw new Error("middle");
  return sum.value;
}
function make(): Sum { return Sum.make(); }

// The thread gets one reference of its own for each object, and gives them back with a JNIEnv of its own.
const threadNew = c.fn<(thread: ptr, options: ptr, work: usize, context: ptr) => i32>("pthread_create");
const threadEnd = c.fn<(thread: usize, answer: ptr) => i32>("pthread_join");
const BATCH = 10000, batch = room(BATCH * 8 + 16);

function givenAway(): void {
  const work = foreign.addressOf(java_thread_give_back);
  for (let round = 0; round < N / BATCH; round += 1) {
    for (let i = 0; i < BATCH; i += 1) mem.writePtr(batch, 16 + i * 8, retainReference(Sum.make().nativeReference));
    mem.writeUsize(batch, 8, BATCH);
    if (threadNew(values, 0, work, batch) !== 0 || threadEnd(mem.readUsize(values, 0), 0) !== 0) failed += 1;
  }
}

@abi("value", "raw-return")
function Java_Run_result(): i32 {
  const list = Room.make();
  check("local", () => { for (let i = 0; i < N; i += 1) { const sum = Sum.make(); sum.value; } });
  check("object of a call", () => { list.add(Sum.make()); for (let i = 0; i < N; i += 1) list.get(0).value; list.clear(); });
  check("exception of the program", () => { for (let i = 0; i < N; i += 1) { try { throwing(); } catch { continue; } } });
  check("exception of Java", () => { for (let i = 0; i < N; i += 1) { try { const sum = Sum.make(); list.get(5).value; sum.value; } catch { continue; } } });
  check("given to another thread", givenAway);
  check("field", () => { for (let i = 0; i < N; i += 1) owner = new Owner(Sum.make()); }, SEEN);
  check("returned and used", () => { for (let i = 0; i < N; i += 1) make().value; }, SEEN);
  check("captured", () => { for (let i = 0; i < N; i += 1) { const sum = Sum.make(); const read = (): number => sum.value; read(); } }, SEEN);
  check("kept in use", () => {
    sums = [];
    for (let i = 0; i < 1000; i += 1) sums.push(Sum.make());
    collect();
    for (const sum of sums) if (sum.value !== 0) failed += 1;
    if (alive() < 1000) failed += 1;
    sums = [];
  }, 1000 + SEEN);
  return failed;
}
