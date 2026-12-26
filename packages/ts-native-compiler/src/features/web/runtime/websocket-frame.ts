/** The frame that a client sends (RFC 6455, 5.2): whole, and masked as it must be. */
import { abi } from "native:ffi";
import type { ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";

"use raw";

/** Writes the frame to `to`, which has room for `length` + 14 bytes. Returns its length. */
function ntsc_web_frame(to: ptr, opcode: u32, mask: u32, from: ptr, length: usize): usize {
  mem.writeU8(to, 0, 128 + opcode);
  let at = 2;
  if (length < 126) {
    mem.writeU8(to, 1, 128 + length);
  } else if (length < 65536) {
    mem.writeU8(to, 1, 254);
    mem.writeU8(to, 2, length >> 8);
    mem.writeU8(to, 3, length & 255);
    at = 4;
  } else {
    mem.writeU8(to, 1, 255);
    let index = 0;
    while (index < 8) {
      mem.writeU8(to, 2 + index, (length >> (56 - index * 8)) & 255);
      index = index + 1;
    }
    at = 10;
  }
  mem.writeU32(to, at, mask);
  at = at + 4;
  let done = 0;
  while (done + 4 <= length) {
    mem.writeU32(to, at + done, mem.readU32(from, done) ^ mask);
    done = done + 4;
  }
  while (done < length) {
    mem.writeU8(to, at + done, mem.readU8(from, done) ^ ((mask >> ((done & 3) * 8)) & 255));
    done = done + 1;
  }
  return at + length;
}
abi.c(ntsc_web_frame);
