/** Code points in UTF-8. */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";

"use raw";

/** The code point at `address`; half of a surrogate pair is its own. */
export function unicodePoint(address: number): number {
  const lead = mem.readU8(address, 0);
  if (lead < 0x80) return lead;
  const second = mem.readU8(address, 1) & 63;
  if (lead < 0xe0) return ((lead & 31) << 6) | second;
  const third = mem.readU8(address, 2) & 63;
  if (lead < 0xf0) return ((lead & 15) << 12) | (second << 6) | third;
  return ((lead & 7) << 18) | (second << 12) | (third << 6) | (mem.readU8(address, 3) & 63);
}

export function unicodeSize(code: number): number {
  return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
}

/** Writes `code` at `to`, and gives where the next one goes. */
export function unicodeWrite(to: number, code: number): number {
  if (code < 0x80) {
    mem.writeU8(to, 0, code);
    return to + 1;
  }
  if (code < 0x800) {
    mem.writeU8(to, 0, 0xc0 | (code >> 6));
    mem.writeU8(to, 1, 0x80 | (code & 63));
    return to + 2;
  }
  if (code < 0x10000) {
    mem.writeU8(to, 0, 0xe0 | (code >> 12));
    mem.writeU8(to, 1, 0x80 | ((code >> 6) & 63));
    mem.writeU8(to, 2, 0x80 | (code & 63));
    return to + 3;
  }
  mem.writeU8(to, 0, 0xf0 | (code >> 18));
  mem.writeU8(to, 1, 0x80 | ((code >> 12) & 63));
  mem.writeU8(to, 2, 0x80 | ((code >> 6) & 63));
  mem.writeU8(to, 3, 0x80 | (code & 63));
  return to + 4;
}

/** 1 when the text holds half of a surrogate pair: ED and a byte from A0 on. */
function ntsc_unicode_half(address: ptr, bytes: i32): i32 {
  let at = 1;
  while (at < bytes) {
    if (mem.readU8(address, at) >= 0xa0 && mem.readU8(address, at - 1) === 0xed) return 1;
    at = at + 1;
  }
  return 0;
}
abi.c(ntsc_unicode_half);
