// The C of Android through `c:`, with the types of the NDK: `bun scripts/android/run-on-art.ts` runs it.
import { console } from "native:console";
import { abi } from "native:ffi";
import type { i32 } from "native:ffi";
import { all } from "./c_cases.ts";

@abi("value", "raw-return")
function Java_Run_result(): i32 {
  try { all(); } catch (error) {
    console.log(error instanceof Error ? error.name + ": " + error.message : "?");
    return 1;
  }
  console.log("C_CALL_ANDROID_DONE");
  return 0;
}
