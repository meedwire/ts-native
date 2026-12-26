// 100 thousand calls of each kind through `android:` leave no object of Java alive: Android ends a program with 51,200 references.
// Runs on a device: bun scripts/android/run-on-art.ts fixtures/checks/android/android_lifetime.ts --serial=<device>
import { console } from "native:console";
import { abi, foreign } from "native:ffi";
import type { i32, usize } from "native:ffi";
import { Intent } from "android:android.content";
import { Debug } from "android:android.os";
import { Object as JavaObject, Runtime } from "android:java.lang";
import { ArrayList } from "android:java.util";
import { CRC32 } from "android:java.util.zip";
import { androidCallStaticLong, androidClass, androidEnv, androidLongOut, androidPutObject, androidPutWhole, androidStaticMethod, androidValues } from "../../../packages/ts-native-compiler/src/features/android/runtime/android.ts";

const collect = foreign.lib("c").fn<() => usize>("ntsc_gc_collect");
const N = 100000, SEEN = 16;
let failed = 0;
/** How many objects of a class there are, by the debugger of the virtual machine, which the SDK does not show. */
function alive(name: string): number {
  Runtime.getRuntime()?.gc();
  const env = androidEnv(), machine = androidClass(env, "dalvik/system/VMDebug"), counted = androidClass(env, name);
  const count = androidStaticMethod(env, machine, "countInstancesOfClass", "(Ljava/lang/Class;Z)J");
  androidPutObject(0, counted);
  androidPutWhole(1, 0);
  return androidLongOut(androidCallStaticLong(env, machine, count, androidValues));
}
function overwrite(depth: number): number { return depth === 0 ? 0 : 1 + overwrite(depth - 1); }
function check(name: string, counted: string, work: () => void, seen: number = 0): void {
  const before = alive(counted), memory = Debug.getNativeHeapAllocatedSize();
  for (let i = 0; i < N; i += 1) work();
  overwrite(64);
  collect();
  const left = alive(counted) - before, grown = Debug.getNativeHeapAllocatedSize() - memory;
  const ok = left <= seen && grown < 1048576;
  console.log(ok ? "ok" : "FAIL", name, left, "objects", Math.round(grown / 1024), "KiB");
  if (!ok) failed += 1;
}

@abi("value", "raw-return")
function Java_Run_result(): i32 {
  const sum = "java/util/zip/CRC32", text = "java/lang/String", list = new ArrayList(), intent = new Intent();
  list.add(new CRC32());
  check("new", sum, () => { new CRC32().getValue(); }, SEEN);
  check("an object that comes back", sum, () => { list.get(0); }, SEEN);
  check("a cast", sum, () => { const one = list.get(0); if (one !== null) CRC32.cast(one)?.getValue(); }, SEEN);
  check("an array of objects", sum, () => { list.toArray([new JavaObject()]); }, SEEN);
  // The program has texts of its own meanwhile: a leak would be of the size of the loop.
  check("a text of ASCII", text, () => { intent.setAction("a.b.VIEW"); intent.getAction(); }, 1000);
  check("any text", text, () => { intent.setAction("ação 😀"); intent.getAction(); }, 1000);
  const bytes = new Uint8Array([1, 2, 3]);
  check("bytes", "[B", () => { new CRC32().update(bytes); }, 1000);
  check("an exception of Java", "java/lang/IndexOutOfBoundsException", () => { try { list.get(5); failed += 1; } catch { return; } });
  check("a value that is refused", sum, () => { try { new CRC32().update(1.5); failed += 1; } catch { return; } }, SEEN);
  console.log(failed === 0 ? "ANDROID_LIFETIME_DONE" : "ANDROID_LIFETIME_FAILED");
  return failed;
}
