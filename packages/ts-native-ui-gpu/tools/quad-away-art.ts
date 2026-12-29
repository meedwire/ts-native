// `bun scripts/android/run-on-art.ts` runs it: the engine calls Java on Android, and an executable has none.
import { console } from "native:console";
import { abi } from "native:ffi";
import type { i32 } from "native:ffi";
import { drawAwayScenes } from "./away-scenes.tsx";

@abi("value", "raw-return")
function Java_Run_result(): i32 {
  try { return drawAwayScenes() ? 0 : 1; } catch (error) {
    console.log(error instanceof Error ? error.name + ": " + error.message : "?");
    return 1;
  }
}
