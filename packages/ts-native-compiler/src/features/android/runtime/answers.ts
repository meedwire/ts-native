/**
 * What another Activity answers to the one of the app, for `startForResult` of `android:app`. Android gives it to a method of the class of the
 * Activity, which is of the host: that method calls `nativeActivityResult`, and this file is who it finds. The name is given to Java when the
 * first request is made, so a program that makes none has nothing of this.
 */
import { abi, foreign } from "native:ffi";
import type { i32, ptr, usize, utf8 } from "native:ffi";
import { Map } from "native:map";
import { mem } from "native:mem";
import { ownReference } from "../../native-object/runtime/reference.ts";
import { androidCallVoid, androidEnter, androidEnv, androidIsNothing, androidLeave, androidMethod, androidPassed, androidPutObject, androidPutWhole, androidThrow, androidValues } from "./android.ts";
import { providedActivity } from "./host.ts";

/** `data` is a reference that whoever is called keeps, or 0. */
export type AndroidAnswered = (result: number, data: ptr) => void;

const answersJava = foreign.table("jni", { receiver: 0 }), answersC = foreign.lib("c");
const answersClass = answersJava.fn<(env: ptr, object: ptr) => ptr>("GetObjectClass");
const answersRegister = answersJava.fn<(env: ptr, kind: ptr, methods: ptr, count: i32) => i32>("RegisterNatives");
const answersThrown = answersJava.fn<(env: ptr) => void>("ExceptionClear");
const answersLocal = answersJava.fn<(env: ptr, object: ptr) => ptr>("NewLocalRef");
const answersText = answersC.fn<(text: utf8) => ptr>("strdup"), answersMemory = answersC.fn<(bytes: usize) => ptr>("malloc");

const HOOK = "nativeActivityResult", DESCRIPTOR = "(IILandroid/content/Intent;)V";
const waiting = new Map<number, AndroidAnswered>();
let lastRequest = 0, isBound = false;

function androidActivityAnswered(env: ptr, _activity: ptr, request: i32, result: i32, data: ptr): void {
  const done = waiting.get(request);
  // An Activity that began in a process that is gone.
  if (done === undefined) return;
  waiting.delete(request);
  try {
    done(result, androidIsNothing(data) ? 0 : ownReference(env, answersLocal(env, data)));
  } catch (error) {
    androidThrow(env, error instanceof Error ? error.message : "the program threw something that is not an Error");
  }
}
abi.c(androidActivityAnswered);

// All the Activities of the class, so also the one that Android makes again while the other one is open.
function bind(env: ptr, kind: ptr): void {
  if (isBound) return;
  const word = mem.wordBytes(), method = answersMemory(word * 3);
  mem.writePtr(method, 0, answersText(HOOK));
  mem.writePtr(method, word, answersText(DESCRIPTOR));
  mem.writePtr(method, word * 2, foreign.addressOf(androidActivityAnswered));
  if (answersRegister(env, kind, method, 1) !== 0) {
    answersThrown(env);
    throw new Error("android: startForResult needs an Activity that passes on its onActivityResult: `private external fun " + HOOK + "(request: Int, result: Int, data: Intent?)`");
  }
  isBound = true;
}

export function askAnotherActivity(intent: ptr, done: AndroidAnswered): void {
  const env = androidEnv(), activity = providedActivity();
  androidEnter(env);
  try {
    const kind = answersClass(env, activity);
    bind(env, kind);
    const start = androidMethod(env, kind, "startActivityForResult", "(Landroid/content/Intent;I)V");
    lastRequest += 1;
    waiting.set(lastRequest, done);
    androidPutObject(0, intent);
    androidPutWhole(1, lastRequest);
    androidCallVoid(env, activity, start, androidValues);
    try { androidPassed(env, "Activity.startActivityForResult"); } catch (error) {
      waiting.delete(lastRequest);
      throw error;
    }
  } finally { androidLeave(env); }
}
