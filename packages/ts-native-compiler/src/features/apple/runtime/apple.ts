/**
 * What the classes that `generate.ts` writes share: names of the runtime of Objective-C, values that go in and come out.
 * An answer of the system is counted once for the program; what a call makes on the way goes with the pool around it.
 */
import "native:string";
import { foreign } from "native:ffi";
import type { isize, ptr, u32, u8, usize, utf8 } from "native:ffi";
import { framework } from "native:link";
import { Map } from "native:map";
import { mem } from "native:mem";
import { nativeReferenceOf } from "../../native-object/runtime/object.ts";
import type { NativeObject } from "../../native-object/runtime/object.ts";
import { retainReference } from "../../native-object/runtime/reference.ts";
import { wholeOf } from "../../native-object/runtime/whole.ts";

framework("Foundation");

const appleC = foreign.lib("c");
export const appleClass = appleC.fn<(name: utf8) => ptr>("objc_getClass");
export const appleProtocol = appleC.fn<(name: utf8) => ptr>("objc_getProtocol");
export const appleName = appleC.fn<(name: utf8) => ptr>("sel_registerName");
/** Every call is made in a pool of its own, because a program without a loop of events has none. */
// The mark of a pool only goes back to the system: as a number, a call does not make an object for it.
export const applePool = appleC.fn<() => usize>("objc_autoreleasePoolPush");
export const appleEnd = appleC.fn<(pool: usize) => void>("objc_autoreleasePoolPop");
/** How many `autoreleasepool` are open: inside one, a call uses its pool. */
export let appleHeld = 0;
/** One pool for every call that `work` makes, as `autoreleasepool` of Swift: what the system makes on the way is given back at its end. */
export function autoreleasepool<T>(work: () => T): T {
  const pool = applePool();
  appleHeld += 1;
  try { return work(); } finally {
    appleHeld -= 1;
    appleEnd(pool);
  }
}
const autorelease = appleC.fn<(object: ptr) => ptr>("objc_autorelease");
const textMake = appleC.fn<(allocator: ptr, bytes: utf8, length: usize, encoding: u32, external: u8) => ptr>("CFStringCreateWithBytes");
const bytesMake = appleC.fn<(allocator: ptr, bytes: ptr, length: usize) => ptr>("CFDataCreate");
const bytesOpen = appleC.fn<(allocator: ptr, room: usize) => ptr>("CFDataCreateMutable");
const symbolOf = appleC.fn<(library: isize, name: utf8) => ptr>("dlsym");
const memoryOf = appleC.fn<(bytes: usize) => ptr>("malloc");
const memoryBack = appleC.fn<(at: ptr) => void>("free");

const send = appleC.fn<(to: ptr, what: ptr) => ptr>("objc_msgSend");
const sendObject = appleC.fn<(to: ptr, what: ptr, a: ptr) => ptr>("objc_msgSend");
const sendPlace = appleC.fn<(to: ptr, what: ptr, a: usize) => ptr>("objc_msgSend");
const sendSize = appleC.fn<(to: ptr, what: ptr) => usize>("objc_msgSend");
const sendEncoded = appleC.fn<(to: ptr, what: ptr, encoding: usize) => usize>("objc_msgSend");
const sendAsk = appleC.fn<(to: ptr, what: ptr, a: ptr) => u8>("objc_msgSend");
const sendText = appleC.fn<(to: ptr, what: ptr) => utf8>("objc_msgSend");
const sendLetters = appleC.fn<(to: ptr, what: ptr, letters: ptr) => ptr>("objc_msgSend");
const sendAt = appleC.fn<(to: ptr, what: ptr, value: ptr, at: isize) => void>("objc_msgSend");
const sendBytes = appleC.fn<(to: ptr, what: ptr, into: ptr, length: usize) => void>("objc_msgSend");

const UTF8 = 4, CF_UTF8 = 0x08000100, EVERY_IMAGE = -2;
const LIST = appleClass("NSMutableArray"), LIST_NEW = appleName("array"), LIST_ADD = appleName("addObject:");
const LIST_COUNT = appleName("count"), LIST_AT = appleName("objectAtIndex:"), SPLIT = appleName("componentsSeparatedByString:");
const TEXT = appleName("UTF8String"), TEXT_BYTES = appleName("lengthOfBytesUsingEncoding:");
const DATA_LENGTH = appleName("length"), DATA_BYTES = appleName("getBytes:length:");
const IS_KIND = appleName("isKindOfClass:"), CONFORMS = appleName("conformsToProtocol:"), ABOUT = appleName("localizedDescription");
const LETTERS = appleClass("NSString"), LETTERS_NEW = appleName("stringWithUTF8String:");
const REQUEST = appleClass("NSInvocation"), REQUEST_NEW = appleName("invocationWithMethodSignature:"), SHAPE_OF = appleName("methodSignatureForSelector:");
const REQUEST_TO = appleName("setTarget:"), REQUEST_WHAT = appleName("setSelector:"), REQUEST_GIVE = appleName("setArgument:atIndex:"), REQUEST_RUN = appleName("invoke");
const REQUEST_ANSWER = appleName("getReturnValue:"), ANSWER_SHAPE = appleName("methodSignature"), ANSWER_SIZE = appleName("methodReturnLength");

export function appleIsNothing(value: ptr): boolean { return mem.addr(value) === 0; }

// What goes in. An object made here goes with the pool of the call.
// The texts of the system that the program names, which are read before anything else of it runs. The system may know one by where it is: another
// that says the same is not it (`NSRunLoopCommonModes`).
const texts = new Map<string, ptr>();
export function appleTextIn(text: string): ptr {
  const known = texts.size === 0 ? undefined : texts.get(text);
  if (known !== undefined) return known;
  // The text is in UTF-8, and its length is of bytes.
  const made = textMake(0, text, text.byteLength, CF_UTF8, 0);
  if (appleIsNothing(made)) throw new TypeError("apple: a text that is not whole: it was cut in the middle of a character");
  return autorelease(made);
}
export function appleTextOrNothingIn(text: string | null): ptr { return text === null ? 0 : appleTextIn(text); }
export function appleBytesIn(bytes: Uint8Array): ptr {
  // An empty CFData of the other kind has no address, and the keychain takes that for no value.
  return autorelease(bytes.length === 0 ? bytesOpen(0, 0) : bytesMake(0, mem.bytes(bytes), bytes.length));
}
export function appleBytesOrNothingIn(bytes: Uint8Array | null): ptr { return bytes === null ? 0 : appleBytesIn(bytes); }
/** Text for a function of C: it lives as long as the pool of the call. */
export function appleLettersIn(text: string): ptr { return send(appleTextIn(text), TEXT); }
export function appleLettersOrNothingIn(text: string | null): ptr { return text === null ? 0 : appleLettersIn(text); }
export function appleListIn<T>(list: readonly T[], item: (one: T) => ptr): ptr {
  const made = send(LIST, LIST_NEW);
  for (const one of list) sendObject(made, LIST_ADD, item(one));
  return made;
}
export function appleObjectIn(object: NativeObject | null): ptr { return object === null ? 0 : nativeReferenceOf(object); }
export function appleAnyIn(value: NativeObject | string | Uint8Array | null): ptr {
  if (typeof value === "string") return appleTextIn(value);
  return value instanceof Uint8Array ? appleBytesIn(value) : appleObjectIn(value);
}
export function appleWholeIn(value: number, least: number, most: number): number {
  if (!Number.isInteger(value) || value < least || value > most) throw new RangeError("apple: " + value + " is not a whole number from " + least + " to " + most);
  return value;
}

/** `NSNotFound`, the one answer that is no quantity: the largest integer of 64 bits, as a number reads it. */
const NOT_FOUND = 9223372036854775807;
function appleIsNotFound(value: ptr): boolean {
  const word = new Uint8Array(8);
  mem.writePtr(mem.bytes(word), 0, value);
  return word.every((byte, at) => byte === (at === 7 ? 127 : 255));
}

// What comes out, still in the pool of the call.
export function appleWholeOut(value: ptr, signed: boolean): number {
  const whole = wholeOf(value, signed);
  if (whole === null && appleIsNotFound(value)) return NOT_FOUND;
  if (whole === null) throw new RangeError("apple: the system answered an integer that a number cannot hold");
  return whole;
}
/** Text and bytes that the system made for the program: the pool of the call gives them back. */
export function appleGivenBack(value: ptr): ptr { return appleIsNothing(value) ? value : autorelease(value); }
export function appleTextOut(text: ptr): string {
  const read: string = sendText(text, TEXT);
  // What the system reads as C ends at the first NUL.
  return read.byteLength === sendEncoded(text, TEXT_BYTES, UTF8) ? read : appleListOut(sendObject(text, SPLIT, appleTextIn("\0")), appleTextOut).join("\0");
}
export function appleTextOrNothingOut(text: ptr): string | null { return appleIsNothing(text) ? null : appleTextOut(text); }
export function appleBytesOut(data: ptr): Uint8Array {
  const length = sendSize(data, DATA_LENGTH), bytes = new Uint8Array(length);
  if (length > 0) sendBytes(data, DATA_BYTES, mem.bytes(bytes), length);
  return bytes;
}
export function appleBytesOrNothingOut(data: ptr): Uint8Array | null { return appleIsNothing(data) ? null : appleBytesOut(data); }
export function appleListOut<T>(list: ptr, item: (one: ptr) => T): T[] {
  const out: T[] = [], count = sendSize(list, LIST_COUNT);
  for (let i = 0; i < count; i += 1) out.push(item(sendPlace(list, LIST_AT, i)));
  return out;
}
export function appleLettersOut(letters: ptr): string { return appleTextOut(applePresent(sendLetters(LETTERS, LETTERS_NEW, letters), "a text of C that is not UTF-8")); }
export function appleLettersOrNothingOut(letters: ptr): string | null { return appleIsNothing(letters) ? null : appleLettersOut(letters); }
const nameOfSelector = appleC.fn<(selector: ptr) => ptr>("sel_getName");
export function appleSelectorOut(selector: ptr): string { return appleLettersOut(nameOfSelector(selector)); }
/** An answer that the header says is never nothing. */
export function applePresent(value: ptr, what: string): ptr {
  if (appleIsNothing(value)) throw new Error("apple: " + what + " answered nothing");
  return value;
}
export function appleKept(value: ptr, what: string): ptr { return retainReference(applePresent(value, what)); }

/** Memory that stays, for what a call reads or answers by an address: whoever writes there is read before the next one. */
export function appleRoom(bytes: number): ptr { return memoryOf(bytes); }
/** A message written in memory, for what does not go in the registers of a call: the system knows from the method how each part goes. */
export function appleRequest(to: ptr, what: ptr): ptr {
  const request = sendObject(REQUEST, REQUEST_NEW, applePresent(sendObject(to, SHAPE_OF, what), "a message that the object does not know"));
  sendObject(request, REQUEST_TO, to);
  sendObject(request, REQUEST_WHAT, what);
  return request;
}
/** The first argument is the third: before it go the object and the name. */
export function appleGive(request: ptr, at: number, value: ptr): void { sendAt(request, REQUEST_GIVE, value, at); }
const LARGEST_ANSWER = 1024, answerRoom = appleRoom(LARGEST_ANSWER);
export function appleAnswer(request: ptr): ptr {
  send(request, REQUEST_RUN);
  const bytes = sendSize(send(request, ANSWER_SHAPE), ANSWER_SIZE);
  if (bytes > LARGEST_ANSWER) throw new RangeError("apple: an answer of " + bytes + " bytes");
  if (bytes > 0) sendObject(request, REQUEST_ANSWER, answerRoom);
  return answerRoom;
}

/** A call that ends in `error:` gets a place for it, and what comes there is thrown. */
export function appleErrorPlace(): ptr {
  const place = memoryOf(8);
  mem.writeUsize(place, 0, 0);
  return place;
}
export function appleCheck(worked: boolean, place: ptr, what: string): void {
  const error = mem.readPtr(place, 0);
  memoryBack(place);
  if (worked) return;
  throw new Error(appleIsNothing(error) ? "apple: " + what + " failed" : appleTextOut(send(error, ABOUT)));
}

export function appleIsKind(object: NativeObject, kind: ptr): boolean { return sendAsk(nativeReferenceOf(object), IS_KIND, kind) !== 0; }
export function appleConforms(object: NativeObject, protocol: ptr): boolean { return sendAsk(nativeReferenceOf(object), CONFORMS, protocol) !== 0; }
/** The object at an address that came from outside, counted once more for the program. */
export function appleAt(pointer: ptr, kind: ptr, isProtocol: boolean, name: string): ptr {
  applePresent(pointer, name + ".fromPointer");
  if (sendAsk(pointer, isProtocol ? CONFORMS : IS_KIND, kind) === 0) throw new TypeError("apple: the object at this address is not a " + name);
  return retainReference(pointer);
}
/** Before the pool of a call ends: nothing counts nothing. */
export const appleRetain = appleC.fn<(object: ptr) => void>("objc_retain");
/** The value of a constant of a framework, which is an object. */
export function appleConstant(name: string): ptr { return mem.readPtr(applePresent(symbolOf(EVERY_IMAGE, name), name), 0); }
export function appleTextConstant(name: string): string {
  const pool = applePool();
  const constant = appleConstant(name), text = appleTextOut(constant);
  appleEnd(pool);
  texts.set(text, constant);
  return text;
}
