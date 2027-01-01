import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { DIGEST_BYTES, hex } from "./channel-hex.ts";
import { withMemory } from "./channel-memory.ts";

const digest = foreign.lib("bcrypt").fn<(kind: ptr, secret: ptr, secretBytes: u32, data: ptr, bytes: u32, out: ptr, room: u32) => i32>("BCryptHash");
const SHA256 = 0x41;

export function digestOf(at: number, bytes: number): string {
  return withMemory(DIGEST_BYTES, (out): string => {
    if (digest(SHA256, 0, 0, at, bytes, out, DIGEST_BYTES) !== 0) throw new Error("native-background: Windows gives no SHA-256");
    return hex(out);
  });
}
