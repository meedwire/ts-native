/**
 * The `Application` of the process, for `android:context`. Android says which it is by `ActivityThread.currentApplication`, which is not in the SDK
 * and which every version has: an app that the system starts for work has no Activity that somebody could hand over.
 */
import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { mem } from "native:mem";
import { ownReference } from "../../native-object/runtime/reference.ts";
import { androidCallObject, androidCallStaticObject, androidClass, androidEnter, androidEnv, androidLeave, androidMethod, androidPassed, androidPutObject, androidStaticMethod, androidTextIn, androidValues } from "./android.ts";
import { androidListener } from "./listener.ts";

/** An app that runs its modules in a thread of its own may ask before the main one has made the Application, which it is doing. */
const WAITS = 5_000;
const sleep = foreign.lib("c").fn<(us: u32) => i32>("usleep");

let application: ptr = 0;
export function applicationOfTheProcess(): ptr {
  for (let waits = 0; mem.addr(application) === 0; waits++) {
    findApplication();
    if (mem.addr(application) !== 0) break;
    if (waits === WAITS) throw new Error("android: the system made no Application for this process");
    sleep(1_000);
  }
  return application;
}
function findApplication(): void {
  const env = androidEnv();
  androidEnter(env);
  try {
    const kind = androidClass(env, "android/app/ActivityThread"), found = androidCallStaticObject(env, kind, androidStaticMethod(env, kind, "currentApplication", "()Landroid/app/Application;"), androidValues);
    androidPassed(env, "ActivityThread.currentApplication");
    if (mem.addr(found) !== 0) application = ownReference(env, found);
  } finally { androidLeave(env); }
}

/**
 * A class of the app itself, while the modules of the program run: the library is still being loaded then, and `FindClass` only knows the classes of
 * the system. The app is the one that has the others.
 */
export function androidClassOfTheApp(env: ptr, name: string): ptr {
  const app = applicationOfTheProcess();
  androidEnter(env);
  try {
    const loader = androidCallObject(env, app, androidMethod(env, androidClass(env, "android/content/Context"), "getClassLoader", "()Ljava/lang/ClassLoader;"), androidValues);
    androidPassed(env, "Context.getClassLoader");
    const load = androidMethod(env, androidClass(env, "java/lang/ClassLoader"), "loadClass", "(Ljava/lang/String;)Ljava/lang/Class;");
    androidPutObject(0, androidTextIn(env, name.replaceAll("/", ".")));
    const found = androidCallObject(env, loader, load, androidValues);
    androidPassed(env, name);
    return ownReference(env, found);
  } finally { androidLeave(env); }
}
let listens = false;
/** What gives a function to Java needs `Listener.kt`, which is of the app too. */
export function androidListenerOfTheApp(env: ptr): void {
  if (listens) return;
  androidListener(env, androidClassOfTheApp(env, "dev/nativets/Listener"));
  listens = true;
}
