// The CRC-32 of the zlib that macOS, iOS and Android already have.
import { foreign } from "native:ffi";
import type { ptr, u32, usize } from "native:ffi";
import { library } from "native:link";
import { mem } from "native:mem";

library("z");
const of = foreign.lib("c").fn<(start: usize, at: ptr, length: u32) => usize>("crc32");

export function crc32(bytes: Uint8Array, start: number, end: number): number {
  return of(0, mem.addr(mem.bytes(bytes)) + start, end - start);
}
