// The objects that no scope owns, in a program with a collector: alive while somebody can reach them, given back after.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, usize, utf8 } from "native:ffi";
import { NativeObject } from "../../../packages/ts-native-compiler/src/features/native-object/runtime/object.ts";

const objc = foreign.lib("c");
const objcClass = objc.fn<(name: utf8) => ptr>("objc_getClass");
const selector = objc.fn<(name: utf8) => ptr>("sel_registerName");
const send = objc.fn<(to: ptr, what: ptr) => ptr>("objc_msgSend");
const count = objc.fn<(to: ptr, what: ptr) => usize>("objc_msgSend");
const retain = objc.fn<(object: ptr) => ptr>("objc_retain");
const collect = objc.fn<() => usize>("ntsc_gc_collect");

const RETAIN_COUNT = selector("retainCount");
const only = send(objcClass("NSObject"), selector("new"));

class Thing extends NativeObject {
  static shared(): Thing { return new Thing(retain(only)); }
  static maybe(some: boolean): Thing | null { return some ? new Thing(retain(only)) : null; }
  get next(): Thing { return new Thing(retain(this.nativeReference)); }
  touch(): number { return count(this.nativeReference, RETAIN_COUNT); }
}
function references(): number { return count(only, RETAIN_COUNT); }

class Owner {
  thing: Thing;
  constructor(thing: Thing) { this.thing = thing; }
}
function made(): Thing { return Thing.shared(); }

const N = 100000;
const forever = Thing.shared();
let owner: Owner | null = null;
let list: Thing[] = [];

// The collector reads the stack as it is, with what older calls left there: `overwrite` writes over it, and each work
// has its own function. The last ones may still be in sight.
const SEEN = 16;
function overwrite(depth: number): number { return depth === 0 ? 0 : 1 + overwrite(depth - 1); }
function settle(): number {
  overwrite(64);
  collect();
  made();
  return references();
}
function fields(): void { for (let i = 0; i < N; i += 1) owner = new Owner(Thing.shared()); }
function returned(): void { for (let i = 0; i < N; i += 1) made().touch(); }
function captured(): void {
  for (let i = 0; i < N; i += 1) {
    const thing = Thing.shared();
    const read = (): number => thing.touch();
    read();
  }
}
function getters(): void { for (let i = 0; i < N; i += 1) owner = new Owner(Thing.shared().next); }

// Given back by the program, and not once more by the collector.
function early(): boolean {
  const before = references();
  for (let i = 0; i < N; i += 1) {
    const mine = new Owner(Thing.shared());
    owner = mine;
    mine.thing.nativeRelease();
    mine.thing.nativeRelease();
  }
  return references() <= before;
}

function fill(count: number): void { for (let i = 0; i < count; i += 1) list.push(Thing.shared()); }
function everyOneAnswers(): boolean {
  for (const thing of list) if (thing.touch() < 1000) return false;
  return true;
}

function run(): number {
  const base = references();
  let step = 0;
  for (const work of [fields, returned, captured, getters]) {
    step += 1;
    work();
    // During the work the limit held, and nobody had to ask.
    if (references() - base > 20000) return step * 10 + 1;
    if (settle() - base > SEEN) return step * 10 + 2;
    if (owner !== null && owner.thing.touch() <= 0) return step * 10 + 3;
  }
  owner = null;
  settle();
  const middle = references();
  if (!early()) return 55;
  // Whoever gives back twice takes from the 100,000 that are not there: the object itself would be gone.
  settle();
  if (Math.abs(references() - middle) > SEEN) return 56;
  fill(1000);
  // All of them are in use.
  if (settle() - base < 1000) return 51;
  if (!everyOneAnswers()) return 52;
  for (let i = 0; i < 20; i += 1) {
    list = [];
    fill(1000);
  }
  list = [];
  // One old word in sight of the collector keeps a whole list, so what stays may be a list or two and not twenty.
  if (settle() - base > 2000 + SEEN) return 53;
  if (forever.touch() < 2) return 54;
  return 0;
}

// As in an app: the modules have run when the host calls.
overwrite(64);
@abi("value", "raw-return")
function native_object_kept_result(): i32 { return run(); }
