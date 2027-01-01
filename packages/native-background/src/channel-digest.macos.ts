import { foreign } from "native:ffi";
import type { ptr, u32 } from "native:ffi";
import { DIGEST_BYTES, hex } from "./channel-hex.ts";
import { withMemory } from "./channel-memory.ts";

const digest = foreign.lib("c").fn<(data: ptr, bytes: u32, out: ptr) => ptr>("CC_SHA256");

export function digestOf(at: number, bytes: number): string {
  return withMemory(DIGEST_BYTES, (out): string => {
    digest(at, bytes, out);
    return hex(out);
  });
}
