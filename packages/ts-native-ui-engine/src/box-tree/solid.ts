// The threads that decode call it, and they make no value: it would race the collector.
import type { i32, usize } from "native:ffi";
import { mem } from "native:mem";

"use raw";

// What became of a picture that was decoded: its texels are there, and in the second nothing shows through any of them.
export const PICTURE_READY = 1, PICTURE_SOLID = 3;
export function readyState(texels: usize, bytes: usize): i32 {
  for (let at = texels + 3; at < texels + bytes; at += 4) if (mem.readU8(at, 0) !== 255) return PICTURE_READY;
  return PICTURE_SOLID;
}
