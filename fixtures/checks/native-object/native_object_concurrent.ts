// A reference that waits for a promise, one used while the system calls the program back, and one that another thread gives back.
import { console } from "native:console";
import { abi, foreign } from "native:ffi";
import type { isize, ptr, usize, utf8 } from "native:ffi";
import { NativeObject } from "../../../packages/ts-native-compiler/src/features/native-object/runtime/object.ts";

const system = foreign.lib("c");
const objcClass = system.fn<(name: utf8) => ptr>("objc_getClass");
const selector = system.fn<(name: utf8) => ptr>("sel_registerName");
const send = system.fn<(to: ptr, what: ptr) => ptr>("objc_msgSend");
const count = system.fn<(to: ptr, what: ptr) => usize>("objc_msgSend");
const retain = system.fn<(object: ptr) => ptr>("objc_retain");
const queueOf = system.fn<(priority: isize, flags: usize) => ptr>("dispatch_get_global_queue");
const groupCreate = system.fn<() => ptr>("dispatch_group_create");
const groupAsync = system.fn<(group: ptr, queue: ptr, context: ptr, work: usize) => void>("dispatch_group_async_f");
const groupWait = system.fn<(group: ptr, timeout: usize) => isize>("dispatch_group_wait");
const later = system.fn<(seconds: isize, nanoseconds: isize) => usize>("dispatch_time");
const syncOn = system.fn<(queue: ptr, context: ptr, work: usize) => void>("dispatch_sync_f");
const queueCreate = system.fn<(name: utf8, attributes: ptr) => ptr>("dispatch_queue_create");

const RETAIN_COUNT = selector("retainCount");
const only = send(objcClass("NSObject"), selector("new"));

class Thing extends NativeObject {
  static shared(): Thing { return new Thing(retain(only)); }
  get next(): Thing { return new Thing(retain(this.nativeReference)); }
  touch(): number { return count(this.nativeReference, RETAIN_COUNT); }
  /** The system calls `work` before this one returns. */
  during(work: usize): number { syncOn(serial, this.nativeReference, work); return this.touch(); }
  /** A reference that the other thread owns from here on. */
  giveTo(group: ptr, work: usize): void { groupAsync(group, global, retain(this.nativeReference), work); }
}
function references(): number { return count(only, RETAIN_COUNT); }
let failed = 0;
function expectLeft(name: string, before: number, left: number): void {
  const more = references() - before;
  if (more === left) { console.log("ok", name); return; }
  failed += 1;
  console.log("FAIL", name, "left", more, "expected", left);
}

const serial = queueCreate("native-object", 0);
const global = queueOf(0, 0);

// Called by the system in the middle of a message, on this thread.
let seen = 0;
function calledBack(context: ptr): void {
  const thing = Thing.shared();
  seen += thing.next.touch() > 0 && context !== 0 ? 1 : 0;
}
abi.c(calledBack);

// Runs on the threads of the system: nothing of the heap here, only the reference it was given.
const release = system.fn<(object: ptr) => void>("objc_release");
const symbol = system.fn<(handle: isize, name: utf8) => usize>("dlsym");
const releaseAddress = symbol(-2, "objc_release");

const N = 100000;
const start = references();
for (let i = 0; i < N; i += 1) Thing.shared().during(foreign.addressOf(calledBack));
expectLeft("called back", start, 0);
if (seen !== N) { failed += 1; console.log("FAIL callbacks", seen); }

const group = groupCreate();
for (let i = 0; i < N; i += 1) Thing.shared().giveTo(group, releaseAddress);
if (groupWait(group, later(0, 20000000000)) !== 0) { failed += 1; console.log("FAIL threads did not finish"); }
expectLeft("given to another thread", start, 0);
release(retain(only));

async function waits(ready: Promise<void>): Promise<number> {
  const thing = Thing.shared();
  await ready;
  return thing.next.touch();
}
async function fails(ready: Promise<void>): Promise<number> {
  const thing = Thing.shared();
  await ready;
  if (thing.touch() > 0) throw new Error("after");
  return 0;
}
async function rounds(): Promise<number> {
  let total = 0;
  for (let i = 0; i < 1000; i += 1) {
    const thing = Thing.shared();
    await Promise.resolve();
    total += thing.touch() > 0 ? 1 : 0;
  }
  return total;
}

async function run(): Promise<void> {
  let go = (): void => {};
  const ready = new Promise<void>((resolve) => { go = resolve; });
  const all: Promise<number>[] = [];
  for (let i = 0; i < 1000; i += 1) all.push(waits(ready));
  expectLeft("while they wait", start, 1000);
  go();
  await Promise.all(all);
  expectLeft("after the wait", start, 0);

  let caught = 0;
  for (let i = 0; i < 1000; i += 1) {
    try { await fails(Promise.resolve()); } catch { caught += 1; }
  }
  expectLeft("exception after the wait", start, 0);
  if (caught !== 1000 || await rounds() !== 1000) { failed += 1; console.log("FAIL rounds"); }
  expectLeft("a loop that waits", start, 0);
  if (failed === 0) console.log("NATIVE_OBJECT_CONCURRENT_DONE");
}
void run();
