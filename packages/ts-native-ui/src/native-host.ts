// What the platform gives the app for its own native modules: the JNIEnv of the thread that draws and runs the handlers, and the
// Activity, held for the whole program. They exist from the first frame on, not while the modules start.
import { shareActivity } from "./activity.ts";

export type NativeEnv = import("native:jni").JNIEnv;
export type NativeHost = import("native:jni").jobject;

let nativeEnv: NativeEnv | undefined, nativeHost: NativeHost | undefined;
let nativeWaiting: (() => void)[] = [];

export function getNativeEnv(): NativeEnv | undefined { return nativeEnv; }
export function getNativeHost(): NativeHost | undefined { return nativeHost; }
// Runs it as soon as both are there.
export function onNativeReady(callback: () => void): void {
  if (nativeEnv !== undefined && nativeHost !== undefined) callback(); else nativeWaiting.push(callback);
}
export function __ntui_set_native_env(env: NativeEnv): void { nativeEnv = env; }
export function __ntui_set_native_host(host: NativeHost): void {
  const waiting = nativeWaiting;
  nativeHost = host;
  shareActivity(host);
  nativeWaiting = [];
  for (const callback of waiting) callback();
}
