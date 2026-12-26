// Who gives back each object of the system. The checks count the references of one object that lives through all of them.
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { ptr, usize, utf8 } from "native:ffi";
import { NativeObject } from "../../../packages/ts-native-compiler/src/features/native-object/runtime/object.ts";

const objc = foreign.lib("c");
const objcClass = objc.fn<(name: utf8) => ptr>("objc_getClass");
const selector = objc.fn<(name: utf8) => ptr>("sel_registerName");
const send = objc.fn<(to: ptr, what: ptr) => ptr>("objc_msgSend");
const count = objc.fn<(to: ptr, what: ptr) => usize>("objc_msgSend");
const retain = objc.fn<(object: ptr) => ptr>("objc_retain");

const RETAIN_COUNT = selector("retainCount");
const only = send(objcClass("NSObject"), selector("new"));

// Written by hand as the compiler generates them.
class Thing extends NativeObject {
  static shared(): Thing { return new Thing(retain(only)); }
  static maybe(some: boolean): Thing | null { return some ? new Thing(retain(only)) : null; }
  get next(): Thing { return new Thing(retain(this.nativeReference)); }
  isSame(other: Thing): boolean { return count(this.nativeReference, RETAIN_COUNT) === count(other.nativeReference, RETAIN_COUNT); }
  touch(): number { return count(this.nativeReference, RETAIN_COUNT); }
  fail(): Thing { throw new Error("system"); }
}

function references(): number { return count(only, RETAIN_COUNT); }
let failed = 0;
function check(name: string, run: () => void, left: number = 0): void {
  const before = references();
  for (let i = 0; i < 1000; i += 1) run();
  const more = references() - before;
  if (more === left) { console.log("ok", name); return; }
  failed += 1;
  console.log("FAIL", name, "left", more, "expected", left);
}

function use(thing: Thing): number { return thing.touch(); }
function chain(thing: Thing, times: number): number { return times === 0 ? thing.touch() : chain(thing.next, times - 1); }
function early(stop: boolean): number {
  const thing = Thing.shared();
  if (stop) return thing.touch();
  return thing.next.touch();
}
function throwing(): number {
  const thing = Thing.shared();
  const other = thing.next;
  if (other.touch() > 0) throw new Error("middle");
  return thing.touch();
}

check("local", () => { const thing = Thing.shared(); thing.touch(); });
check("temporary", () => { Thing.shared().touch(); });
check("getter chain", () => { Thing.shared().next.next.touch(); });
check("alias", () => { const a = Thing.shared(); const b = a; b.touch(); });
check("argument of the system", () => { Thing.shared().isSame(Thing.shared()); });
check("argument of a function", () => { use(Thing.shared()); });
check("recursion", () => { chain(Thing.shared(), 3); });
check("early return", () => { early(true); early(false); });
check("maybe", () => { const a = Thing.maybe(true); const b = Thing.maybe(false); if (a !== null && b === null) a.touch(); });
check("optional chain", () => { Thing.maybe(true)?.touch(); Thing.maybe(false)?.next.touch(); Thing.maybe(true)?.next.touch(); });
check("nullish", () => { (Thing.maybe(false) ?? Thing.shared()).touch(); });
check("conditional", () => { const a = references() > 0 ? Thing.shared() : Thing.maybe(true); a?.touch(); });
check("loop body", () => { for (let i = 0; i < 3; i += 1) { const thing = Thing.shared(); if (i === 1) continue; thing.touch(); } });
check("loop condition", () => { let i = 0; while (Thing.shared().touch() > 0 && i < 3) i += 1; });
check("loop without a block", () => { for (let i = 0; i < 3; i += 1) Thing.shared().touch(); });
check("break", () => { for (;;) { const thing = Thing.shared(); if (thing.touch() > 0) break; } });
check("switch", () => { switch (references() > 0 ? 1 : 2) { case 1: { const a = Thing.shared(); a.touch(); break; } default: Thing.shared().touch(); } });
check("exception of the program", () => { try { throwing(); } catch { return; } });
check("exception of the system", () => { try { Thing.shared().fail(); } catch { return; } });
check("exception in an argument", () => { try { Thing.shared().isSame(Thing.shared().fail()); } catch { return; } });
check("arrow with an expression", () => { const f = (): number => Thing.shared().next.touch(); f(); });

if (failed !== 0) throw new Error("NATIVE_OBJECT_LIFETIME " + failed);
console.log("NATIVE_OBJECT_LIFETIME_DONE");
