/** `string.normalize` on the numbers of `canonical-raw.ts`: what goes together again, and the bytes of the answer. */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { packedNext, packedOpen } from "./packed.ts";
import { unicodeSize, unicodeWrite } from "./points.ts";

"use raw";

/** Places of the table of pairs: a power of two, less than half full. */
const UNICODE_PAIRS = 2048;

function unicodePairPlace(first: number, second: number): number {
  return (first * 37 + second * 5) & (UNICODE_PAIRS - 1);
}

/** The run of each pair that NFC puts together, plus one, at the place its two code points give or in the next free one. `packed` says which ones stay apart. */
function ntsc_unicode_make_pairs(packed: ptr, places: ptr, canonical: ptr): void {
  packedOpen(packed);
  const runs = canonical + mem.readU32(canonical, 0), targets = canonical + mem.readU32(canonical, 4), size = mem.readU32(canonical, 8);
  mem.fill(places, 0, UNICODE_PAIRS * 2);
  let left = packedNext(), apart = packedNext(), run = 0, entry = 0;
  while (run < size) {
    const start = mem.readU16(runs, run * 8 + 4);
    if (entry === apart) {
      left = left - 1;
      if (left > 0) apart = apart + packedNext();
    } else if (mem.readU16(runs, run * 8 + 12) - start === 2) {
      let place = unicodePairPlace(mem.readU32(targets, start * 4), mem.readU32(targets, start * 4 + 4));
      while (mem.readU16(places, place * 2) !== 0) place = (place + 1) & (UNICODE_PAIRS - 1);
      mem.writeU16(places, place * 2, run + 1);
    }
    entry = entry + mem.readU16(runs, run * 8 + 6);
    run = run + 1;
  }
}
abi.c(ntsc_unicode_make_pairs);

/** The character that is `first` and `second` together, or 0. */
function unicodeJoin(first: number, second: number, canonical: number, places: number): number {
  if (first >= 0x1100 && first <= 0x1112) {
    return second >= 0x1161 && second <= 0x1175 ? 0xac00 + ((first - 0x1100) * 21 + second - 0x1161) * 28 : 0;
  }
  if (first >= 0xac00 && first <= 0xd7a3) return second > 0x11a7 && second <= 0x11c2 && (first - 0xac00) % 28 === 0 ? first + second - 0x11a7 : 0;
  const runs = canonical + mem.readU32(canonical, 0), targets = canonical + mem.readU32(canonical, 4);
  let place = unicodePairPlace(first, second), run = mem.readU16(places, place * 2);
  while (run !== 0) {
    const start = mem.readU16(runs, run * 8 - 4) * 4;
    if (mem.readU32(targets, start) === first && mem.readU32(targets, start + 4) === second) return mem.readU32(runs, run * 8 - 8);
    place = (place + 1) & (UNICODE_PAIRS - 1);
    run = mem.readU16(places, place * 2);
  }
  return 0;
}

/** Puts together in place what can be of the first `count` items, and gives how many are left. */
function ntsc_unicode_compose(items: ptr, count: i32, canonical: ptr, places: ptr): i32 {
  // `starter` is the place after the last letter, 0 when there is none, and `before` the class of what was kept after it.
  let starter = 0, before = 0, kept = 0, at = 0;
  while (at < count) {
    const item = mem.readU32(items, at * 4), group = item & 255;
    let joined = 0;
    // Nothing joins below U+0300. A mark after another one of the same class, or a letter after a mark, does not reach the starter.
    if (item >= 0x30000 && starter !== 0 && (kept === starter || (group !== 0 && before < group))) {
      joined = unicodeJoin(mem.readU32(items, starter * 4 - 4) >> 8, item >> 8, canonical, places);
    }
    if (joined !== 0) mem.writeU32(items, starter * 4 - 4, joined * 256);
    else {
      if (group === 0) starter = kept + 1;
      before = group;
      mem.writeU32(items, kept * 4, item);
      kept = kept + 1;
    }
    at = at + 1;
  }
  return kept;
}
abi.c(ntsc_unicode_compose);

/** How many bytes the first `count` items take. */
function ntsc_unicode_bytes(items: ptr, count: i32): i32 {
  let size = 0, at = 0;
  while (at < count) {
    size = size + unicodeSize(mem.readU32(items, at * 4) >> 8);
    at = at + 1;
  }
  return size;
}
abi.c(ntsc_unicode_bytes);

/** Writes the first `count` items as text. */
function ntsc_unicode_spell(items: ptr, count: i32, out: ptr): void {
  let to = out, at = 0;
  while (at < count) {
    to = unicodeWrite(to, mem.readU32(items, at * 4) >> 8);
    at = at + 1;
  }
}
abi.c(ntsc_unicode_spell);

/** 1 when each of the `bytes` bytes is below `limit`. */
function ntsc_unicode_below(address: ptr, bytes: i32, limit: i32): i32 {
  let at = 0;
  while (at < bytes) {
    if (mem.readU8(address, at) >= limit) return 0;
    at = at + 1;
  }
  return 1;
}
abi.c(ntsc_unicode_below);
