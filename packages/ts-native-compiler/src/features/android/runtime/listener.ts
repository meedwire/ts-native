/** The functions that the program gave to Java, and the way back to them: `Listener.kt` is the other side. */
import { abi, foreign } from "native:ffi";
import type { f64, i32, isize, ptr } from "native:ffi";
import { Map } from "native:map";
import { mem } from "native:mem";
import {
  androidCallDouble, androidCallStaticLong, androidCallStaticObject, androidClass, androidIsNothing, androidMethod, androidPassed, androidPutDouble, androidPutLong, androidPutObject,
  androidStaticMethod, androidTextIn, androidThrow, androidValues,
} from "./android.ts";

/**
 * `which` is the number of the method in the list that `androidListen` got, and `values` what Java gave to it. It asks for the `JNIEnv` itself: a pointer that goes
 * through a function kept in a value loses its top byte, and the one of the main thread, made before the app, has the mark of Android there.
 */
export type AndroidDoes = (which: number, values: ptr) => ptr;

const listenerJava = foreign.table("jni", { receiver: 0 });
const listenerItem = listenerJava.fn<(env: ptr, array: ptr, at: i32) => ptr>("GetObjectArrayElement");
const listenerLocal = listenerJava.fn<(env: ptr, object: ptr) => ptr>("NewLocalRef");

const LISTENER = "dev/nativets/Listener";
const listening = new Map<number, AndroidDoes>();
let listenersMade = 0;
let listenerClass: ptr = 0, listenerMake: ptr = 0, listenerGone: ptr = 0, listenerNumber: ptr = 0, listenerBoxes: ptr = 0, listenerBox: ptr = 0;

function listenerReady(env: ptr): void {
  if (androidIsNothing(listenerClass)) androidListener(env, androidClass(env, LISTENER));
}
/** `kind` is the class of `Listener.kt`. */
export function androidListener(env: ptr, kind: ptr): void {
  listenerNumber = androidMethod(env, androidClass(env, "java/lang/Number"), "doubleValue", "()D");
  listenerBoxes = androidClass(env, "java/lang/Double");
  listenerBox = androidStaticMethod(env, listenerBoxes, "valueOf", "(D)Ljava/lang/Double;");
  listenerMake = androidStaticMethod(env, kind, "make", "(JLjava/lang/Class;Ljava/lang/String;)Ljava/lang/Object;");
  listenerGone = androidStaticMethod(env, kind, "gone", "()J");
  listenerClass = kind;
}

/** An object of Java, in a local reference, of the interface `kind`. The functions live while Java holds it. */
export function androidListen(env: ptr, kind: ptr, given: string, does: AndroidDoes): ptr {
  listenerReady(env);
  for (let gone = mem.addr(androidCallStaticLong(env, listenerClass, listenerGone, androidValues)); gone !== 0; gone = mem.addr(androidCallStaticLong(env, listenerClass, listenerGone, androidValues))) listening.delete(gone);
  listenersMade += 1;
  const id = listenersMade, names = androidTextIn(env, given);
  listening.set(id, does);
  androidPutLong(0, id);
  androidPutObject(1, kind);
  androidPutObject(2, names);
  const made = androidCallStaticObject(env, listenerClass, listenerMake, androidValues);
  androidPassed(env, LISTENER);
  return made;
}

/** What Java gave to a method, at the place `at`. */
export function androidGivenAt(env: ptr, values: ptr, at: number): ptr { return listenerItem(env, values, at); }
export function androidGivenNumber(env: ptr, values: ptr, at: number): f64 { return androidCallDouble(env, listenerItem(env, values, at), listenerNumber, androidValues); }
export function androidGivenLong(env: ptr, values: ptr, at: number): number {
  const value = androidGivenNumber(env, values, at);
  if (!Number.isSafeInteger(value)) throw new RangeError("android: Java gave an integer that a number cannot hold");
  return value;
}
/** What the program answers: a number, whatever is the type of the method, or an object that lives until Java has it. */
export function androidAnswerNumber(env: ptr, value: number): ptr {
  androidPutDouble(0, value);
  return androidCallStaticObject(env, listenerBoxes, listenerBox, androidValues);
}
export function androidAnswerObject(env: ptr, reference: ptr): ptr { return androidIsNothing(reference) ? 0 : listenerLocal(env, reference); }

function Java_dev_nativets_Listener_call(env: ptr, _kind: ptr, id: isize, which: i32, values: ptr): ptr {
  try {
    const does = listening.get(mem.addr(id));
    return does === undefined ? 0 : does(which, values);
  } catch (error) {
    androidThrow(env, error instanceof Error ? error.message : "the program threw something that is not an Error");
    return 0;
  }
}
abi.c(Java_dev_nativets_Listener_call);
