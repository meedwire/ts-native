// The components of the system in the window of Android: views in the one that the host keeps under the page (`Natives` in `MainActivity.kt`).
import { foreign } from "native:ffi";
import type { i32, JNIEnv, jobject, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import type { NativeLayer } from "@meedwire/ts-native-ui-engine/box-tree/natives";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";

const table = foreign.table("jni", { receiver: 0 });
const classOf = table.fn<(env: JNIEnv, object: jobject) => ptr>("GetObjectClass");
const methodOf = table.fn<(env: JNIEnv, kind: ptr, name: utf8, signature: utf8) => usize>("GetMethodID");
const call = table.fn<(env: JNIEnv, object: jobject, method: usize, args: usize) => void>("CallVoidMethodA");

// CONTAINER is a reference that lives as long as the window.
export function androidNatives(env: JNIEnv, container: jobject): NativeLayer {
  const kind = classOf(env, container), view = "(Landroid/view/View;)V", args = reserveRegion(40);
  const add = methodOf(env, kind, "add", view), hide = methodOf(env, kind, "hide", view), remove = methodOf(env, kind, "remove", view), place = methodOf(env, kind, "place", "(Landroid/view/View;IIII)V"), ask = methodOf(env, kind, "ask", "()V");
  const tell = (method: usize, of: number): void => {
    mem.writeUsize(args, 0, of);
    call(env, container, method, args);
  };
  return {
    add: (of: number): void => { tell(add, of); },
    place: (of: number, left: number, top: number, width: number, height: number): void => {
      mem.writeI32(args, 8, left);
      mem.writeI32(args, 16, top);
      mem.writeI32(args, 24, width);
      mem.writeI32(args, 32, height);
      tell(place, of);
    },
    hide: (of: number): void => { tell(hide, of); },
    remove: (of: number): void => { tell(remove, of); },
    ask: (): void => { call(env, container, ask, args); },
  };
}
