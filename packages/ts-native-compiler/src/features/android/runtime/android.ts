/**
 * What the classes that `generate.ts` writes share: classes and members of Java by name, values that go in and come out.
 * A class and a member are looked up once. What a call makes on the way is a local reference, which ends with the frame around it.
 */
import "native:string";
import { foreign } from "native:ffi";
import type { f32, f64, i32, isize, ptr, u16, u8, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { NativeObject } from "../../native-object/runtime/object.ts";
import { ownReference, retainReference } from "../../native-object/runtime/reference.ts";
import { wholeOf } from "../../native-object/runtime/whole.ts";

export { javaEnv as androidEnv } from "../../native-object/runtime/reference.ts";

const androidJava = foreign.table("jni", { receiver: 0 }), androidC = foreign.lib("c");
const findClass = androidJava.fn<(env: ptr, name: utf8) => ptr>("FindClass");
const methodId = androidJava.fn<(env: ptr, kind: ptr, name: utf8, descriptor: utf8) => ptr>("GetMethodID");
const staticMethodId = androidJava.fn<(env: ptr, kind: ptr, name: utf8, descriptor: utf8) => ptr>("GetStaticMethodID");
const fieldId = androidJava.fn<(env: ptr, kind: ptr, name: utf8, descriptor: utf8) => ptr>("GetFieldID");
const staticFieldId = androidJava.fn<(env: ptr, kind: ptr, name: utf8, descriptor: utf8) => ptr>("GetStaticFieldID");
const isInstance = androidJava.fn<(env: ptr, object: ptr, kind: ptr) => u8>("IsInstanceOf");
const hasThrown = androidJava.fn<(env: ptr) => u8>("ExceptionCheck");
const throwNow = androidJava.fn<(env: ptr, exception: ptr) => i32>("Throw");
const thrown = androidJava.fn<(env: ptr) => ptr>("ExceptionOccurred");
const forget = androidJava.fn<(env: ptr) => void>("ExceptionClear");
const pushFrame = androidJava.fn<(env: ptr, room: i32) => i32>("PushLocalFrame");
const popFrame = androidJava.fn<(env: ptr, keep: ptr) => ptr>("PopLocalFrame");
const newObject = androidJava.fn<(env: ptr, kind: ptr, method: ptr, values: ptr) => ptr>("NewObjectA");
const askObject = androidJava.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => ptr>("CallObjectMethodA");
const plainText = androidJava.fn<(env: ptr, text: utf8) => ptr>("NewStringUTF");
const textUnits = androidJava.fn<(env: ptr, text: ptr) => i32>("GetStringLength");
const textBytes = androidJava.fn<(env: ptr, text: ptr) => i32>("GetStringUTFLength");
const textRegion = androidJava.fn<(env: ptr, text: ptr, from: i32, length: i32, into: ptr) => void>("GetStringUTFRegion");
const arrayLength = androidJava.fn<(env: ptr, array: ptr) => i32>("GetArrayLength");
const objectsNew = androidJava.fn<(env: ptr, length: i32, kind: ptr, first: ptr) => ptr>("NewObjectArray");
const objectAt = androidJava.fn<(env: ptr, array: ptr, at: i32) => ptr>("GetObjectArrayElement");
const objectPut = androidJava.fn<(env: ptr, array: ptr, at: i32, value: ptr) => void>("SetObjectArrayElement");
const bytesNew = androidJava.fn<(env: ptr, length: i32) => ptr>("NewByteArray");
const bytesSet = androidJava.fn<(env: ptr, array: ptr, from: i32, length: i32, memory: ptr) => void>("SetByteArrayRegion");
const bytesOfText = androidJava.fn<(env: ptr, array: ptr, from: i32, length: i32, text: utf8) => void>("SetByteArrayRegion");
const bytesGet = androidJava.fn<(env: ptr, array: ptr, from: i32, length: i32, memory: ptr) => void>("GetByteArrayRegion");
const intsNew = androidJava.fn<(env: ptr, length: i32) => ptr>("NewIntArray");
const intsSet = androidJava.fn<(env: ptr, array: ptr, from: i32, length: i32, memory: ptr) => void>("SetIntArrayRegion");
const intsGet = androidJava.fn<(env: ptr, array: ptr, from: i32, length: i32, memory: ptr) => void>("GetIntArrayRegion");
const longsNew = androidJava.fn<(env: ptr, length: i32) => ptr>("NewLongArray");
const longsSet = androidJava.fn<(env: ptr, array: ptr, from: i32, length: i32, memory: ptr) => void>("SetLongArrayRegion");
const longsGet = androidJava.fn<(env: ptr, array: ptr, from: i32, length: i32, memory: ptr) => void>("GetLongArrayRegion");
const floatsNew = androidJava.fn<(env: ptr, length: i32) => ptr>("NewFloatArray");
const floatsSet = androidJava.fn<(env: ptr, array: ptr, from: i32, length: i32, memory: ptr) => void>("SetFloatArrayRegion");
const floatsGet = androidJava.fn<(env: ptr, array: ptr, from: i32, length: i32, memory: ptr) => void>("GetFloatArrayRegion");
const doublesNew = androidJava.fn<(env: ptr, length: i32) => ptr>("NewDoubleArray");
const doublesSet = androidJava.fn<(env: ptr, array: ptr, from: i32, length: i32, memory: ptr) => void>("SetDoubleArrayRegion");
const doublesGet = androidJava.fn<(env: ptr, array: ptr, from: i32, length: i32, memory: ptr) => void>("GetDoubleArrayRegion");

export const androidNew = newObject;
export const androidCallObject = askObject;
export const androidCallBoolean = androidJava.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => u8>("CallBooleanMethodA");
export const androidCallByte = androidJava.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => u8>("CallByteMethodA");
export const androidCallChar = androidJava.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => u16>("CallCharMethodA");
export const androidCallShort = androidJava.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => u16>("CallShortMethodA");
export const androidCallInt = androidJava.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => i32>("CallIntMethodA");
export const androidCallLong = androidJava.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => ptr>("CallLongMethodA");
export const androidCallFloat = androidJava.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => f32>("CallFloatMethodA");
export const androidCallDouble = androidJava.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => f64>("CallDoubleMethodA");
export const androidCallVoid = androidJava.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => void>("CallVoidMethodA");
export const androidCallStaticObject = androidJava.fn<(env: ptr, kind: ptr, method: ptr, values: ptr) => ptr>("CallStaticObjectMethodA");
export const androidCallStaticBoolean = androidJava.fn<(env: ptr, kind: ptr, method: ptr, values: ptr) => u8>("CallStaticBooleanMethodA");
export const androidCallStaticByte = androidJava.fn<(env: ptr, kind: ptr, method: ptr, values: ptr) => u8>("CallStaticByteMethodA");
export const androidCallStaticChar = androidJava.fn<(env: ptr, kind: ptr, method: ptr, values: ptr) => u16>("CallStaticCharMethodA");
export const androidCallStaticShort = androidJava.fn<(env: ptr, kind: ptr, method: ptr, values: ptr) => u16>("CallStaticShortMethodA");
export const androidCallStaticInt = androidJava.fn<(env: ptr, kind: ptr, method: ptr, values: ptr) => i32>("CallStaticIntMethodA");
export const androidCallStaticLong = androidJava.fn<(env: ptr, kind: ptr, method: ptr, values: ptr) => ptr>("CallStaticLongMethodA");
export const androidCallStaticFloat = androidJava.fn<(env: ptr, kind: ptr, method: ptr, values: ptr) => f32>("CallStaticFloatMethodA");
export const androidCallStaticDouble = androidJava.fn<(env: ptr, kind: ptr, method: ptr, values: ptr) => f64>("CallStaticDoubleMethodA");
export const androidCallStaticVoid = androidJava.fn<(env: ptr, kind: ptr, method: ptr, values: ptr) => void>("CallStaticVoidMethodA");
export const androidGetObject = androidJava.fn<(env: ptr, object: ptr, field: ptr) => ptr>("GetObjectField");
export const androidGetBoolean = androidJava.fn<(env: ptr, object: ptr, field: ptr) => u8>("GetBooleanField");
export const androidGetByte = androidJava.fn<(env: ptr, object: ptr, field: ptr) => u8>("GetByteField");
export const androidGetChar = androidJava.fn<(env: ptr, object: ptr, field: ptr) => u16>("GetCharField");
export const androidGetShort = androidJava.fn<(env: ptr, object: ptr, field: ptr) => u16>("GetShortField");
export const androidGetInt = androidJava.fn<(env: ptr, object: ptr, field: ptr) => i32>("GetIntField");
export const androidGetLong = androidJava.fn<(env: ptr, object: ptr, field: ptr) => ptr>("GetLongField");
export const androidGetFloat = androidJava.fn<(env: ptr, object: ptr, field: ptr) => f32>("GetFloatField");
export const androidGetDouble = androidJava.fn<(env: ptr, object: ptr, field: ptr) => f64>("GetDoubleField");
export const androidGetStaticObject = androidJava.fn<(env: ptr, kind: ptr, field: ptr) => ptr>("GetStaticObjectField");
export const androidGetStaticBoolean = androidJava.fn<(env: ptr, kind: ptr, field: ptr) => u8>("GetStaticBooleanField");
export const androidGetStaticByte = androidJava.fn<(env: ptr, kind: ptr, field: ptr) => u8>("GetStaticByteField");
export const androidGetStaticChar = androidJava.fn<(env: ptr, kind: ptr, field: ptr) => u16>("GetStaticCharField");
export const androidGetStaticShort = androidJava.fn<(env: ptr, kind: ptr, field: ptr) => u16>("GetStaticShortField");
export const androidGetStaticInt = androidJava.fn<(env: ptr, kind: ptr, field: ptr) => i32>("GetStaticIntField");
export const androidGetStaticLong = androidJava.fn<(env: ptr, kind: ptr, field: ptr) => ptr>("GetStaticLongField");
export const androidGetStaticFloat = androidJava.fn<(env: ptr, kind: ptr, field: ptr) => f32>("GetStaticFloatField");
export const androidGetStaticDouble = androidJava.fn<(env: ptr, kind: ptr, field: ptr) => f64>("GetStaticDoubleField");
export const androidSetObject = androidJava.fn<(env: ptr, object: ptr, field: ptr, value: ptr) => void>("SetObjectField");
export const androidSetBoolean = androidJava.fn<(env: ptr, object: ptr, field: ptr, value: i32) => void>("SetBooleanField");
export const androidSetByte = androidJava.fn<(env: ptr, object: ptr, field: ptr, value: i32) => void>("SetByteField");
export const androidSetChar = androidJava.fn<(env: ptr, object: ptr, field: ptr, value: i32) => void>("SetCharField");
export const androidSetShort = androidJava.fn<(env: ptr, object: ptr, field: ptr, value: i32) => void>("SetShortField");
export const androidSetInt = androidJava.fn<(env: ptr, object: ptr, field: ptr, value: i32) => void>("SetIntField");
export const androidSetLong = androidJava.fn<(env: ptr, object: ptr, field: ptr, value: isize) => void>("SetLongField");
export const androidSetFloat = androidJava.fn<(env: ptr, object: ptr, field: ptr, value: f32) => void>("SetFloatField");
export const androidSetDouble = androidJava.fn<(env: ptr, object: ptr, field: ptr, value: f64) => void>("SetDoubleField");

const memoryOf = androidC.fn<(bytes: usize) => ptr>("malloc");
const memoryBack = androidC.fn<(at: ptr) => void>("free");
// It answers where it found the empty text, which is where it began: the bytes there come back as a text.
const textAt = androidC.fn<(at: ptr, what: utf8) => utf8>("strstr");

// Java takes at most 255 values, and copies them before anything of it runs: one place serves every call.
const ANDROID_PLACE = 8, ANDROID_MOST = 255;
export const androidValues = memoryOf(ANDROID_MOST * ANDROID_PLACE);

export function androidIsNothing(value: ptr): boolean { return mem.addr(value) === 0; }

// An exception of Java is one of the program, with what Java says of it.
let throwableToString: ptr = 0;
export function androidPassed(env: ptr, what: string): void {
  if (hasThrown(env) === 0) return;
  pushFrame(env, 4);
  const exception = thrown(env);
  forget(env);
  if (androidIsNothing(throwableToString)) throwableToString = methodId(env, findClass(env, "java/lang/Object"), "toString", "()Ljava/lang/String;");
  const about = askObject(env, exception, throwableToString, androidValues);
  let said = "exception";
  if (hasThrown(env) !== 0) forget(env);
  else if (!androidIsNothing(about)) said = androidTextOut(env, about);
  popFrame(env, 0);
  throw new Error("android: " + what + ": " + said);
}
/** An error of the program becomes an exception of whoever called it. The caller of this returns at once. */
export function androidThrow(env: ptr, message: string): void {
  const kind = findClass(env, "java/lang/RuntimeException"), make = methodId(env, kind, "<init>", "(Ljava/lang/String;)V");
  const text = androidTextIn(env, message);
  androidPutObject(0, text);
  throwNow(env, newObject(env, kind, make, androidValues));
}
/** A class that the program uses is held for good, and with it what is known of its members. */
export function androidClass(env: ptr, name: string): ptr {
  const found = findClass(env, name);
  androidPassed(env, name);
  return ownReference(env, found);
}
export function androidMethod(env: ptr, kind: ptr, name: string, descriptor: string): ptr {
  const found = methodId(env, kind, name, descriptor);
  androidPassed(env, name);
  return found;
}
export function androidStaticMethod(env: ptr, kind: ptr, name: string, descriptor: string): ptr {
  const found = staticMethodId(env, kind, name, descriptor);
  androidPassed(env, name);
  return found;
}
export function androidField(env: ptr, kind: ptr, name: string, descriptor: string): ptr {
  const found = fieldId(env, kind, name, descriptor);
  androidPassed(env, name);
  return found;
}
export function androidStaticField(env: ptr, kind: ptr, name: string, descriptor: string): ptr {
  const found = staticFieldId(env, kind, name, descriptor);
  androidPassed(env, name);
  return found;
}

export function androidEnter(env: ptr): void {
  if (pushFrame(env, 16) !== 0) { forget(env); throw new Error("android: no memory for the references of a call"); }
}
export function androidLeave(env: ptr): void { popFrame(env, 0); }

// What goes in.
const wideNumber = new Float64Array(1), wideWords = new Uint32Array(wideNumber.buffer), shortNumber = new Float32Array(1), shortWords = new Uint32Array(shortNumber.buffer);
const ANDROID_HALF = 4294967296, ANDROID_LARGEST = Number.MAX_SAFE_INTEGER;
function longAt(memory: ptr, at: number, value: number): void {
  mem.writeU32(memory, at, value >>> 0);
  mem.writeU32(memory, at + 4, Math.floor(value / ANDROID_HALF) >>> 0);
}
function doubleAt(memory: ptr, at: number, value: number): void {
  wideNumber[0] = value;
  mem.writeU32(memory, at, wideWords[0] ?? 0);
  mem.writeU32(memory, at + 4, wideWords[1] ?? 0);
}
function floatAt(memory: ptr, at: number, value: number): void {
  shortNumber[0] = value;
  mem.writeU32(memory, at, shortWords[0] ?? 0);
}
export function androidPutObject(at: number, value: ptr): void { mem.writePtr(androidValues, at * ANDROID_PLACE, value); }
export function androidPutWhole(at: number, value: number): void { mem.writeU32(androidValues, at * ANDROID_PLACE, value >>> 0); }
export function androidPutLong(at: number, value: number): void { longAt(androidValues, at * ANDROID_PLACE, value); }
export function androidPutFloat(at: number, value: number): void { floatAt(androidValues, at * ANDROID_PLACE, value); }
export function androidPutDouble(at: number, value: number): void { doubleAt(androidValues, at * ANDROID_PLACE, value); }

export function androidWholeIn(value: number, least: number, most: number): number {
  if (!Number.isInteger(value) || value < least || value > most) throw new RangeError("android: " + value + " is not a whole number from " + least + " to " + most);
  return value;
}
export function androidLongIn(value: number): number { return androidWholeIn(value, -ANDROID_LARGEST, ANDROID_LARGEST); }
export function androidObjectIn(object: NativeObject | null): ptr { return object === null ? 0 : object.nativeReference; }

let textClass: ptr = 0, textNew: ptr = 0, textToBytes: ptr = 0;
function textReady(env: ptr): void {
  if (!androidIsNothing(textClass)) return;
  const kind = androidClass(env, "java/lang/String");
  textNew = androidMethod(env, kind, "<init>", "([BLjava/lang/String;)V");
  textToBytes = androidMethod(env, kind, "getBytes", "(Ljava/lang/String;)[B");
  textClass = kind;
}
/** 0 for a text of ASCII without zeros, 1 for any other one that is whole, 2 for one that was cut in the middle of a character. */
function textKind(text: string): 0 | 1 | 2 {
  let kind: 0 | 1 = 0;
  // The units of a text here are the bytes of its UTF-8.
  for (let at = 0; at < text.byteLength; at += 1) {
    const lead = text.byteAt(at);
    if (lead > 0 && lead < 128) continue;
    kind = 1;
    if (lead === 0) continue;
    const more = lead >= 194 && lead < 224 ? 1 : lead >= 224 && lead < 240 ? 2 : lead >= 240 && lead < 245 ? 3 : 0;
    if (more === 0 || at + more >= text.byteLength) return 2;
    const second = text.byteAt(at + 1);
    if (second < (lead === 224 ? 160 : lead === 240 ? 144 : 128) || second > (lead === 237 ? 159 : lead === 244 ? 143 : 191)) return 2;
    for (let i = 2; i <= more; i += 1) if ((text.byteAt(at + i) & 192) !== 128) return 2;
    at += more;
  }
  return kind;
}
export function androidTextIn(env: ptr, text: string): ptr {
  // JNI takes a UTF-8 of its own, which is the one of everybody only in the characters of ASCII.
  const kind = textKind(text);
  if (kind === 0) return plainText(env, text);
  if (kind === 2) throw new TypeError("android: a text that is not whole: it was cut in the middle of a character");
  textReady(env);
  const array = bytesNew(env, text.byteLength), encoding = plainText(env, "UTF-8");
  androidPassed(env, "byte[]");
  bytesOfText(env, array, 0, text.byteLength, text);
  androidPutObject(0, array);
  androidPutObject(1, encoding);
  const made = newObject(env, textClass, textNew, androidValues);
  androidPassed(env, "String");
  return made;
}
export function androidTextsIn(env: ptr, list: readonly string[]): ptr {
  textReady(env);
  return androidListIn(env, list, textClass, (one) => androidTextIn(env, one));
}
export function androidTextOrNothingIn(env: ptr, text: string | null): ptr { return text === null ? 0 : androidTextIn(env, text); }
/** For what Java takes as any object, or as any text. */
export function androidAnyIn(env: ptr, value: NativeObject | string | null): ptr { return typeof value === "string" ? androidTextIn(env, value) : androidObjectIn(value); }

export function androidBytesIn(env: ptr, bytes: Uint8Array): ptr {
  const array = bytesNew(env, bytes.length);
  androidPassed(env, "byte[]");
  const memory = memoryOf(bytes.length + 1);
  for (let i = 0; i < bytes.length; i += 1) mem.writeU8(memory, i, bytes[i] ?? 0);
  bytesSet(env, array, 0, bytes.length, memory);
  memoryBack(memory);
  return array;
}
export function androidBytesOrNothingIn(env: ptr, bytes: Uint8Array | null): ptr { return bytes === null ? 0 : androidBytesIn(env, bytes); }
/** Java may have written in the array: the program sees it in its own. */
export function androidBytesBack(env: ptr, array: ptr, bytes: Uint8Array | null): void {
  if (bytes === null) return;
  const memory = memoryOf(bytes.length + 1);
  bytesGet(env, array, 0, bytes.length, memory);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = mem.readU8(memory, i);
  memoryBack(memory);
}

/** The arrays of numbers: `I`, `J`, `F` or `D`, as Java writes them. */
export function androidNumbersIn(env: ptr, list: readonly number[] | null, kind: "I" | "J" | "F" | "D"): ptr {
  if (list === null) return 0;
  const count = list.length, memory = memoryOf(count * 8 + 8);
  let array: ptr = 0;
  if (kind === "I") {
    for (let i = 0; i < count; i += 1) mem.writeU32(memory, i * 4, androidWholeIn(list[i] ?? 0, -2147483648, 2147483647) >>> 0);
    array = intsNew(env, count);
  } else if (kind === "J") {
    for (let i = 0; i < count; i += 1) longAt(memory, i * 8, androidLongIn(list[i] ?? 0));
    array = longsNew(env, count);
  } else if (kind === "F") {
    for (let i = 0; i < count; i += 1) floatAt(memory, i * 4, list[i] ?? 0);
    array = floatsNew(env, count);
  } else {
    for (let i = 0; i < count; i += 1) doubleAt(memory, i * 8, list[i] ?? 0);
    array = doublesNew(env, count);
  }
  if (!androidIsNothing(array)) {
    if (kind === "I") intsSet(env, array, 0, count, memory);
    else if (kind === "J") longsSet(env, array, 0, count, memory);
    else if (kind === "F") floatsSet(env, array, 0, count, memory);
    else doublesSet(env, array, 0, count, memory);
  }
  memoryBack(memory);
  androidPassed(env, "array");
  return array;
}
export function androidNumbersOut(env: ptr, array: ptr, kind: "I" | "J" | "F" | "D"): number[] {
  const count = arrayLength(env, array), memory = memoryOf(count * 8 + 8), out: number[] = [];
  if (kind === "I") intsGet(env, array, 0, count, memory);
  else if (kind === "J") longsGet(env, array, 0, count, memory);
  else if (kind === "F") floatsGet(env, array, 0, count, memory);
  else doublesGet(env, array, 0, count, memory);
  let isWhole = true;
  for (let i = 0; i < count; i += 1) {
    if (kind === "I") out.push(mem.readU32(memory, i * 4) | 0);
    else if (kind === "J") {
      const whole = wholeOf(mem.readPtr(memory, i * 8), true);
      if (whole === null) isWhole = false;
      out.push(whole ?? 0);
    } else if (kind === "F") {
      shortWords[0] = mem.readU32(memory, i * 4);
      out.push(shortNumber[0] ?? 0);
    } else {
      wideWords[0] = mem.readU32(memory, i * 8);
      wideWords[1] = mem.readU32(memory, i * 8 + 4);
      out.push(wideNumber[0] ?? 0);
    }
  }
  memoryBack(memory);
  if (!isWhole) throw new RangeError("android: Java answered an integer that a number cannot hold");
  return out;
}
export function androidNumbersBack(env: ptr, array: ptr, list: number[] | null, kind: "I" | "J" | "F" | "D"): void {
  if (list === null) return;
  const now = androidNumbersOut(env, array, kind);
  for (let i = 0; i < now.length; i += 1) list[i] = now[i] ?? 0;
}
export function androidListIn<T>(env: ptr, list: readonly T[] | null, kind: ptr, item: (one: T) => ptr): ptr {
  if (list === null) return 0;
  const array = objectsNew(env, list.length, kind, 0);
  androidPassed(env, "array");
  for (let i = 0; i < list.length; i += 1) {
    const one = list[i];
    if (one !== undefined) objectPut(env, array, i, item(one));
    androidPassed(env, "array");
  }
  return array;
}
export function androidListOut<T>(env: ptr, array: ptr, item: (one: ptr) => T): T[] {
  const out: T[] = [], count = arrayLength(env, array);
  for (let i = 0; i < count; i += 1) out.push(item(objectAt(env, array, i)));
  return out;
}

// What comes out.
export function androidTextOut(env: ptr, text: ptr): string {
  const units = textUnits(env, text);
  // As many bytes as characters: all are of ASCII, and none is the zero that would end the text in C.
  if (units === textBytes(env, text)) {
    const memory = memoryOf(units + 1);
    textRegion(env, text, 0, units, memory);
    mem.writeU8(memory, units, 0);
    const read = textAt(memory, "");
    memoryBack(memory);
    return read;
  }
  textReady(env);
  androidPutObject(0, plainText(env, "UTF-8"));
  const bytes = askObject(env, text, textToBytes, androidValues);
  androidPassed(env, "String.getBytes");
  const length = arrayLength(env, bytes), memory = memoryOf(length + 1);
  bytesGet(env, bytes, 0, length, memory);
  mem.writeU8(memory, length, 0);
  // What is read as C ends at each zero of the text.
  let read: string = textAt(memory, "");
  while (read.byteLength < length) read += "\u0000" + textAt(mem.addr(memory) + read.byteLength + 1, "");
  memoryBack(memory);
  return read;
}
export function androidTextsOut(env: ptr, array: ptr): string[] { return androidListOut(env, array, (one) => androidTextOut(env, one)); }
let objectToString: ptr = 0;
/** A `CharSequence` is any object that has a text. */
export function androidSequenceOut(env: ptr, value: ptr): string {
  if (androidIsNothing(objectToString)) objectToString = methodId(env, findClass(env, "java/lang/Object"), "toString", "()Ljava/lang/String;");
  const text = askObject(env, value, objectToString, androidValues);
  androidPassed(env, "CharSequence.toString");
  return androidTextOut(env, androidPresent(text, "CharSequence.toString"));
}
export function androidBytesOut(env: ptr, array: ptr): Uint8Array {
  const length = arrayLength(env, array), memory = memoryOf(length + 1), bytes = new Uint8Array(length);
  bytesGet(env, array, 0, length, memory);
  for (let i = 0; i < length; i += 1) bytes[i] = mem.readU8(memory, i);
  memoryBack(memory);
  return bytes;
}
export function androidLongOut(value: ptr): number {
  const whole = wholeOf(value, true);
  if (whole === null) throw new RangeError("android: Java answered an integer that a number cannot hold");
  return whole;
}
/** An answer that Android says is never null. */
export function androidPresent(value: ptr, what: string): ptr {
  if (androidIsNothing(value)) throw new Error("android: " + what + " answered null");
  return value;
}
export function androidOwn(env: ptr, value: ptr, what: string): ptr { return ownReference(env, androidPresent(value, what)); }

/** A class of Java as a value: `activity.getSystemService(ClipboardManager)`. */
export interface AndroidKind<T extends NativeObject> { nativeKind(env: ptr): ptr; nativeWrap(reference: ptr): T }
export function androidIsKind(value: unknown): value is AndroidKind<NativeObject> { return typeof value === "function"; }
/** Two lists of different things are one thing here: another argument tells which method it is for. */
export function androidIsList<T>(value: unknown): value is T { return Array.isArray(value); }
/** What a class makes itself from, when the object is already there. */
export class AndroidHeld { constructor(readonly reference: ptr) {} }

export function androidIs(env: ptr, object: ptr, kind: ptr): boolean { return isInstance(env, object, kind) !== 0; }
/** An object that a class of the program's choice says what is. */
export function androidOfKind<T extends NativeObject>(env: ptr, value: ptr, kind: AndroidKind<T>, what: string): T {
  if (!androidIs(env, value, kind.nativeKind(env))) throw new TypeError("android: " + what + " answered an object of another class");
  return kind.nativeWrap(ownReference(env, value));
}
/** One more reference to an object that somebody else holds. */
export function androidAgain(reference: ptr): ptr { return retainReference(reference); }
