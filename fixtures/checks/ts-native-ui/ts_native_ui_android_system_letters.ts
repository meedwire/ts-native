// The letters that Android lends, in a Java machine: `NTSC_ALLOW_NO_PROVIDER=1 bun scripts/android/run-on-art.ts` runs it.
import { console } from "native:console";
import { abi } from "native:ffi";
import type { i32, JNIEnv, jobject } from "native:ffi";
import { androidLetters } from "@meedwire/ts-native-ui-android/system-letters";
import { checkSystemLetters } from "./system_letters_cases.tsx";

@abi("value", "raw-return")
function Java_Run_result(env: JNIEnv, _class: jobject): i32 {
  try { checkSystemLetters(androidLetters(env), "#ffd84a"); } catch (error) {
    console.log(error instanceof Error ? error.name + ": " + error.message : "?");
    return 1;
  }
  console.log("TS_NATIVE_UI_ANDROID_SYSTEM_LETTERS_DONE");
  return 0;
}
