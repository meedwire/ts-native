import { jni, type Env, type ObjectRef } from "native:jni";
import { foreign, type ptr, type i32 } from "native:ffi";
import { mem } from "native:mem";

const libc = foreign.lib("c");
const initialize = libc.fn<() => void>("main");
const malloc = libc.fn<(size: number) => ptr>("malloc");
const free = libc.fn<(pointer: ptr) => void>("free");
const table = foreign.table("jni", { receiver: 0 });
const getClass = table.fn<(env: Env, obj: ptr) => ptr>("GetObjectClass");
const getMethod = table.fn<(env: Env, cls: ptr, name: string, signature: string) => ptr>("GetStaticMethodID");
const callInt = table.fn<(env: Env, cls: ptr, method: ptr, args: ptr) => i32>("CallStaticIntMethodA");
const deleteLocal = table.fn<(env: Env, obj: ptr) => void>("DeleteLocalRef");
const exceptionPending = table.fn<(env: Env) => boolean>("ExceptionCheck");

@jni.class("interop.NativeMath")
class NativeMath {
  // Host calls once, before other methods; all calls use the same runtime thread.
  @jni.method()
  initialize(): void { initialize(); }

  @jni.method()
  add(a: number, b: number): number { return a + b; }

  @jni.method()
  greet(name: string): string { return "Hello " + name; }

  @jni.method()
  invert(value: boolean): boolean { return !value; }

  @jni.method({ args: "explicit" })
  roundTrip(env: Env, obj: ObjectRef, value: number): number {
    const cls = getClass(env, obj);
    if (cls === 0) return 0;
    const method = getMethod(env, cls, "twice", "(I)I");
    if (method === 0) {
      deleteLocal(env, cls);
      return 0; // Preserve the JVM's pending exception.
    }
    // JNI jvalue is an eight-byte union; .i occupies four bytes.
    const args = malloc(8);
    if (args === 0) {
      deleteLocal(env, cls);
      return 0;
    }
    mem.writeI32(args, 0, value);
    const result = callInt(env, cls, method, args);
    const failed = exceptionPending(env);
    free(args);
    deleteLocal(env, cls);
    if (failed) return 0;
    return result;
  }
}
