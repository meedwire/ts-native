// What decodes a picture on Android. It runs on a thread of its own, so it makes no value: it would race the collector.
import { abi, foreign } from "native:ffi";
import type { i32, ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { readyState } from "@meedwire/ts-native-ui-engine/box-tree/solid";

"use raw";

const pictureDecode = foreign.indirect<(decoder: ptr, pixels: ptr, stride: usize, size: usize) => i32>();
// What the thread of a picture is given: the function, its arguments, where it says it is done, whether the colors come multiplied by the
// alpha, and what the decoder reads while it works: an asset, or a copy of what was downloaded.
export const PICTURE_JOB = 88, J_DECODE = 0, J_DECODER = 8, J_TEXELS = 16, J_STRIDE = 24, J_BYTES = 32, J_STATE = 40, J_SOFT = 44, J_THREAD = 48, J_DELETE = 56, J_ASSET = 64, J_COPY = 72, J_COPIED = 80;
export function ntuiPictureThread(job: usize): usize {
  const texels = mem.readUsize(job, J_TEXELS), bytes = mem.readUsize(job, J_BYTES);
  const failed = pictureDecode(mem.readUsize(job, J_DECODE), mem.readUsize(job, J_DECODER), texels, mem.readUsize(job, J_STRIDE), bytes);
  if (failed === 0 && mem.readI32(job, J_SOFT) !== 0) {
    for (let at = 0; at < bytes; at += 4) {
      const alpha = mem.readU8(texels, at + 3);
      if (alpha === 0 || alpha === 255) continue;
      for (let k = at; k < at + 3; k++) {
        // A whole division, as every one here.
        const color = (mem.readU8(texels, k) * 255 + (alpha >> 1)) / alpha;
        mem.writeU8(texels, k, color > 255 ? 255 : color);
      }
    }
  }
  mem.writeI32(job, J_STATE, failed === 0 ? readyState(texels, bytes) : -1);
  return 0;
}
abi.c(ntuiPictureThread);
