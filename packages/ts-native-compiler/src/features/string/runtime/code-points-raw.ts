/** The search of `isWellFormed` on machine words. */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";

"use raw";

/** 1 when the text holds half of a surrogate pair: ED and a byte from A0 on. Eight bytes at a time where there is no ED. */
function ntsc_string_half(address: ptr, bytes: i32): i32 {
  // Made from halves: a constant of 64 bits does not fit in a number of the source.
  const step = mem.wordBytes();
  let ones = 0x01010101, leads = 0xedededed, tops = 0x80808080;
  if (step === 8) {
    ones = ones | (ones << 32);
    leads = leads | (leads << 32);
    tops = tops | (tops << 32);
  }
  let at = 0;
  while (at < bytes) {
    if (at + step <= bytes) {
      const other = mem.readUsize(address, at) ^ leads;
      if (((other - ones) & ~other & tops) === 0) {
        at = at + step;
        continue;
      }
    }
    if (mem.readU8(address, at) === 0xed && at + 1 < bytes && mem.readU8(address, at + 1) >= 0xa0) return 1;
    at = at + 1;
  }
  return 0;
}
abi.c(ntsc_string_half);
