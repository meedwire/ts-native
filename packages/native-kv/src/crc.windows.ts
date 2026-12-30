// Windows has the same CRC-32 in ntdll.
import { foreign } from "native:ffi";
import type { ptr, u32 } from "native:ffi";
import { mem } from "native:mem";

const of = foreign.lib("ntdll").fn<(start: u32, at: ptr, length: u32) => u32>("RtlComputeCrc32");

export function crc32(bytes: Uint8Array, start: number, end: number): number {
  return of(0, mem.addr(mem.bytes(bytes)) + start, end - start) >>> 0;
}
