/** The functions that the program gave to Objective-C: an object that answers for a protocol, the action of a control, a block. `called.ts` is what the system calls. */
import "native:string";
import { abi, foreign } from "native:ffi";
import type { i32, isize, ptr, u8, usize, utf8 } from "native:ffi";
import { Map } from "native:map";
import { mem } from "native:mem";
import { appleClass, appleIsNothing, appleName, applePresent, appleProtocol, appleRetain } from "./apple.ts";
import {
  BLOCK, BLOCK_ABOUT, BLOCK_CODE, BLOCK_ID, BLOCK_PAGE, OBJECT_TABLE, PAGE, PAGE_BASE, PAGE_BLOCK, PAGE_CALL, PAGE_GONE, PAGE_KEEP, PAGE_LATER_BLOCK, PAGE_LATER_CALL, PAGE_LENGTH, PAGE_LOCK, PAGE_QUEUE, PAGE_SHAPE, PAGE_TARGET,
  PAGE_WAITS, PAGE_WAITS_LENGTH, TABLE, TABLE_COUNT, TABLE_ID, TABLE_PAGE, TABLE_ROW,
  ntscCalledBlockCopy, ntscCalledBlockEnd, ntscCalledEnd, ntscCalledForward, ntscCalledLaterBlock, ntscCalledLaterCall, ntscCalledResponds, ntscCalledShape,
} from "./called.ts";

/** `which` is the number of the method in the list that `appleListen` got, and `call` the NSInvocation. */
export type AppleDoes = (which: number, call: ptr) => void;
/** `room` has the arguments of the block, and where its answer goes. */
export type AppleRuns = (room: ptr) => void;

const listenC = foreign.lib("c");
const listenRoom = listenC.fn<(count: usize, bytes: usize) => ptr>("calloc");
const listenBack = listenC.fn<(at: ptr) => void>("free");
const listenSymbol = listenC.fn<(library: isize, name: utf8) => ptr>("dlsym");
const listenText = listenC.fn<(text: utf8) => ptr>("strdup");
const listenKind = listenC.fn<(base: ptr, name: utf8, extra: usize) => ptr>("objc_allocateClassPair");
const listenField = listenC.fn<(kind: ptr, name: utf8, bytes: usize, align: u8, type: utf8) => u8>("class_addIvar");
const listenFieldOf = listenC.fn<(kind: ptr, name: utf8) => ptr>("class_getInstanceVariable");
const listenPlaceOf = listenC.fn<(field: ptr) => isize>("ivar_getOffset");
const listenMethod = listenC.fn<(kind: ptr, name: ptr, code: ptr, type: utf8) => u8>("class_addMethod");
const listenConforms = listenC.fn<(kind: ptr, protocol: ptr) => u8>("class_addProtocol");
const listenReady = listenC.fn<(kind: ptr) => void>("objc_registerClassPair");
const listenNew = listenC.fn<(kind: ptr, extra: usize) => ptr>("class_createInstance");
const listenKindOf = listenC.fn<(object: ptr) => ptr>("object_getClass");
const listenHold = listenC.fn<(owner: ptr, key: ptr, value: ptr, how: usize) => void>("objc_setAssociatedObject");
const listenCopy = listenC.fn<(block: ptr) => ptr>("objc_retainBlock");
const listenPool = listenC.fn<(object: ptr) => ptr>("objc_autorelease");
const listenLock = listenC.fn<(lock: ptr) => void>("os_unfair_lock_lock");
const listenUnlock = listenC.fn<(lock: ptr) => void>("os_unfair_lock_unlock");
const listenMain = listenC.fn<() => i32>("pthread_main_np");
const listenWrite = listenC.fn<(file: i32, text: utf8, length: usize) => isize>("write");
const listenAbort = listenC.fn<() => void>("abort");
const sendTypes = listenC.fn<(to: ptr, what: ptr, types: utf8) => ptr>("objc_msgSend");
const sendAsks = listenC.fn<(to: ptr, what: ptr) => ptr>("objc_msgSend");
const sendTo = listenC.fn<(to: ptr, what: ptr, value: ptr) => void>("objc_msgSend");
const sendAt = listenC.fn<(to: ptr, what: ptr, value: ptr, at: isize) => void>("objc_msgSend");

const EVERY_IMAGE = -2, RETAINED = 1;
const WAITS = "apple: the system called a function of the program in another thread, and waits for what it does: only the main thread runs the program\n";
const objects = new Map<number, AppleDoes>(), blocks = new Map<number, AppleRuns>(), kinds = new Map<string, ptr>(), kindsMade = new Map<number, string>(), shapes = new Map<string, ptr>();
const givenRoom = listenRoom(1, 1024);
let page: ptr = 0, made = 0, shapeOf: ptr = 0, selectorOf: ptr = 0, givenAt: ptr = 0, answerWith: ptr = 0, stackBlock: ptr = 0;

function ended(error: unknown): void {
  const text = `uncaught, in a function that the system called: ${error instanceof Error ? error.message : "something that is not an Error"}\n`;
  // What Objective-C has open between here and who called it cannot be left in the middle.
  listenWrite(2, text, text.byteLength);
  listenAbort();
}
function ntscListenerCall(self: ptr, call: ptr): void {
  try {
    const table = mem.readPtr(self, OBJECT_TABLE), does = objects.get(mem.readUsize(table, TABLE_ID)), name = mem.addr(sendAsks(call, selectorOf)), count = mem.readUsize(table, TABLE_COUNT);
    for (let which = 0; which < count; which += 1) if (mem.readUsize(table, TABLE + which * TABLE_ROW) === name) return does?.(which, call);
  } catch (error) { ended(error); }
}
abi.c(ntscListenerCall);
function ntscListenerBlock(id: usize, room: ptr): void {
  try { blocks.get(id)?.(room); } catch (error) { ended(error); }
}
abi.c(ntscListenerBlock);

function ready(): void {
  if (listenMain() === 0) throw new Error("apple: only the main thread gives functions to the system");
  if (!appleIsNothing(page)) { forget(); return; }
  const at = listenRoom(1, PAGE);
  mem.writePtr(at, PAGE_QUEUE, applePresent(listenSymbol(EVERY_IMAGE, "_dispatch_main_q"), "the main queue"));
  mem.writePtr(at, PAGE_BASE, appleClass("NSObject"));
  mem.writePtr(at, PAGE_CALL, foreign.addressOf(ntscListenerCall));
  mem.writePtr(at, PAGE_BLOCK, foreign.addressOf(ntscListenerBlock));
  mem.writePtr(at, PAGE_LATER_CALL, foreign.addressOf(ntscCalledLaterCall));
  mem.writePtr(at, PAGE_LATER_BLOCK, foreign.addressOf(ntscCalledLaterBlock));
  mem.writePtr(at, PAGE_KEEP, appleName("retainArguments"));
  mem.writePtr(at, PAGE_TARGET, appleName("target"));
  mem.writePtr(at, PAGE_SHAPE, appleName("methodSignature"));
  mem.writePtr(at, PAGE_LENGTH, appleName("methodReturnLength"));
  mem.writePtr(at, PAGE_WAITS, listenText(WAITS));
  mem.writeUsize(at, PAGE_WAITS_LENGTH, WAITS.byteLength);
  shapeOf = appleName("signatureWithObjCTypes:");
  selectorOf = appleName("selector");
  givenAt = appleName("getArgument:atIndex:");
  answerWith = appleName("setReturnValue:");
  stackBlock = applePresent(listenSymbol(EVERY_IMAGE, "_NSConcreteStackBlock"), "the class of the blocks");
  page = at;
}
// The functions that the system holds no more. It may let one go in any thread, or while the collector gives an object back: nothing of the program runs there.
function forget(): void {
  listenLock(mem.addr(page) + PAGE_LOCK);
  let one = mem.readPtr(page, PAGE_GONE);
  mem.writeUsize(page, PAGE_GONE, 0);
  listenUnlock(mem.addr(page) + PAGE_LOCK);
  while (!appleIsNothing(one)) {
    const id = mem.readUsize(one, 0), next = mem.readPtr(one, 8);
    objects.delete(id);
    blocks.delete(id);
    listenBack(one);
    one = next;
  }
}
function kindOf(protocol: string): ptr {
  const known = kinds.get(protocol);
  if (known !== undefined) return known;
  const kind = applePresent(listenKind(appleClass("NSObject"), `NtscListener_${protocol}`, 0), "a class of the program");
  listenField(kind, "table", 8, 3, "^v");
  listenMethod(kind, appleName("respondsToSelector:"), foreign.addressOf(ntscCalledResponds), "B@::");
  listenMethod(kind, appleName("methodSignatureForSelector:"), foreign.addressOf(ntscCalledShape), "@@::");
  listenMethod(kind, appleName("forwardInvocation:"), foreign.addressOf(ntscCalledForward), "v@:@");
  listenMethod(kind, appleName("dealloc"), foreign.addressOf(ntscCalledEnd), "v@:");
  // The system knows a protocol by its name only when some code of it asks for that.
  const asked = appleProtocol(protocol);
  if (!appleIsNothing(asked)) listenConforms(kind, asked);
  listenReady(kind);
  if (listenPlaceOf(listenFieldOf(kind, "table")) !== OBJECT_TABLE) throw new Error("apple: an object of the program is not as it should be");
  kinds.set(protocol, kind);
  kindsMade.set(mem.addr(kind), protocol);
  return kind;
}

/** An object of the class that answers for `protocol`, counted once. `given` has the name of each method and its types, by the number that the program knows it by. */
export function appleListen(protocol: string, given: string, does: AppleDoes): ptr {
  ready();
  const object = listenNew(kindOf(protocol), 0), words = given.split(" "), count = words.length / 2, table = listenRoom(1, TABLE + count * TABLE_ROW);
  made += 1;
  objects.set(made, does);
  mem.writeUsize(table, TABLE_ID, made);
  mem.writePtr(table, TABLE_PAGE, page);
  mem.writeUsize(table, TABLE_COUNT, count);
  for (let i = 0; i < count; i += 1) {
    const types = words[i * 2 + 1] ?? "";
    let shape = shapes.get(types);
    if (shape === undefined) {
      shape = applePresent(sendTypes(appleClass("NSMethodSignature"), shapeOf, types), types);
      appleRetain(shape);
      shapes.set(types, shape);
    }
    mem.writePtr(table, TABLE + i * TABLE_ROW, appleName(words[i * 2] ?? ""));
    mem.writePtr(table, TABLE + i * TABLE_ROW + 8, shape);
  }
  mem.writePtr(object, OBJECT_TABLE, table);
  return object;
}
/** Where the argument `at` of the method is now, until the next one is asked. */
export function appleGivenAt(call: ptr, at: number): ptr {
  sendAt(call, givenAt, givenRoom, at + 2);
  return givenRoom;
}
export function appleAnswerWith(call: ptr, value: ptr): void { sendTo(call, answerWith, value); }
/** An object that the program answers lives until the system has it. */
export function appleAnswerObject(object: ptr): ptr {
  if (appleIsNothing(object)) return object;
  appleRetain(object);
  return listenPool(object);
}

/** The system does not hold who a control tells things to. The control itself holds what the program made for that. */
export function appleHold(owner: ptr, key: ptr, value: ptr): void {
  if (kindsMade.size === 0) return;
  listenHold(owner, key, !appleIsNothing(value) && kindsMade.has(mem.addr(listenKindOf(value))) ? value : 0, RETAINED);
}
/** `does` runs when the person uses the control. */
export function appleAct(control: ptr, does: () => void): void {
  const object = appleListen("Action", "ntscAct: v@:@", () => { does(); });
  sendTo(control, appleName("setTarget:"), object);
  sendTo(control, appleName("setAction:"), appleName("ntscAct:"));
  listenHold(control, appleName("setAction:"), object, RETAINED);
  sendAsks(object, appleName("release"));
}

const HAS_ENDS = 0x2000000, HAS_TYPES = 0x40000000;
const abouts = new Map<string, ptr>();
/** A block that runs `runs`, which goes with the pool of the call. `code` is what the system calls, and `types` its shape. */
export function appleBlock(code: ptr, types: string, runs: AppleRuns): ptr {
  ready();
  let about = abouts.get(types);
  if (about === undefined) {
    about = listenRoom(1, 40);
    mem.writeUsize(about, 8, BLOCK);
    mem.writePtr(about, 16, foreign.addressOf(ntscCalledBlockCopy));
    mem.writePtr(about, 24, foreign.addressOf(ntscCalledBlockEnd));
    mem.writePtr(about, 32, listenText(types));
    abouts.set(types, about);
  }
  made += 1;
  blocks.set(made, runs);
  const first = listenRoom(1, BLOCK);
  mem.writePtr(first, 0, stackBlock);
  mem.writeI32(first, 8, HAS_ENDS + HAS_TYPES);
  mem.writePtr(first, BLOCK_CODE, code);
  mem.writePtr(first, BLOCK_ABOUT, about);
  mem.writeUsize(first, BLOCK_ID, made);
  mem.writePtr(first, BLOCK_PAGE, page);
  const block = listenCopy(first);
  listenBack(first);
  return listenPool(block);
}
/** A block that the system gave, counted once more: the one that it has may be of the call that is running. */
export function appleBlockKept(block: ptr, what: string): ptr { return listenCopy(applePresent(block, what)); }
