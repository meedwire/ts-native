// A file of Kotlin beside the program: its classes, with the types that it wrote, called like the ones of Android.
// Runs on a device: bun scripts/android/run-on-art.ts fixtures/checks/android/android_kotlin.ts --serial=<device>
import { console } from "native:console";
import { abi } from "native:ffi";
import type { i32 } from "native:ffi";
import { Uri } from "android:android.net";
import { Battery, BatteryKt } from "./kotlin/Battery.kt";
import { Spares } from "./kotlin/Spares.kt";

let failed = 0;
function check(what: string, isRight: boolean): void {
  if (isRight) return;
  failed += 1;
  console.log(`FAILED ${what}`);
}

function said(run: () => void): string {
  try { run(); } catch (error) { return error instanceof Error ? error.message : "something else"; }
  return "nothing";
}

function all(): void {
  const battery = new Battery("ção");
  const name: string = battery.getName();
  check("a text that is never null", name === "ção");
  check("a text that may be null", battery.owner() === null);
  check("a number", battery.level() === 0.5);
  battery.setKind(7);
  check("a property that changes", battery.getKind() === 7);
  check("a list, and an object of Android", battery.parts(["a", "b"], Uri.parse("a:c")).join() === "a,b,a:c" && battery.parts(["a"], null).join() === "a");
  check("an object of the file", battery.older().getName() === "ção, older");
  const spares: Spares = battery.spares();
  check("a class of another file", spares.getCount() === 3 && new Spares(2).getCount() === 2);
  check("a static, and a Long", Battery.sum(40, 2) === 42);
  check("a function out of a class", BatteryKt.twice("ab") === "abab");
  check("an exception", said(() => { battery.fail(); }).includes("it is gone"));
}

@abi("value", "raw-return")
function Java_Run_result(): i32 {
  const stopped = said(all);
  check(stopped, stopped === "nothing");
  console.log(failed === 0 ? "ANDROID_KOTLIN_DONE" : "ANDROID_KOTLIN_FAILED");
  return failed;
}
