/** `isUtf8` and `isAscii` of native:buffer, woven only when a source imports one of them. */
import { mem } from "native:mem";
import { __ntsc_buffer_bytes_address } from "./address.ts";
import { __ntsc_buffer_point_bytes, __ntsc_buffer_utf8_point } from "./utf8.ts";

/** Where the first byte above 0x7f is, or `size`: eight bytes at a time. */
function __ntsc_buffer_ascii_end(address: number, size: number): number {
  let at = 0;
  while (at + 8 <= size && ((mem.readU32(address, at) | mem.readU32(address, at + 4)) & 0x80808080) === 0) at += 8;
  while (at < size && mem.readU8(address, at) < 0x80) at += 1;
  return at;
}

export function __ntsc_buffer_isAscii(input: ArrayBufferView | ArrayBuffer): boolean {
  return __ntsc_buffer_ascii_end(__ntsc_buffer_bytes_address(input), input.byteLength) === input.byteLength;
}

export function __ntsc_buffer_isUtf8(input: ArrayBufferView | ArrayBuffer): boolean {
  const address = __ntsc_buffer_bytes_address(input), size = input.byteLength;
  let at = __ntsc_buffer_ascii_end(address, size);
  while (at < size) {
    if (__ntsc_buffer_utf8_point(address, at, size) < 0) return false;
    at += __ntsc_buffer_point_bytes();
  }
  return true;
}

export { __ntsc_buffer_isAscii as isAscii, __ntsc_buffer_isUtf8 as isUtf8 };
