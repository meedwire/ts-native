/**
 * Canonical decomposition and order (Unicode, chapter 3.11), for `normalize` and `localeCompare`. A decomposed text is a row of numbers of 4 bytes,
 * each one `code point * 256 + combining class`: the class goes with its letter through the ordering and the composition.
 *
 * A table is laid out in one room of the heap, with 16 bytes of head (where the runs start, where the targets start, how many runs there are), a byte
 * for each page of 64 code points, which says its block, and the blocks: for each code point, its run plus one, or `CLASS` plus its combining class.
 * A run has 8 bytes: the first code point, where its target starts, and how many code points follow one by one, each with a target as far away.
 */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { packedNear, packedNext, packedOpen } from "./packed.ts";
import { unicodePoint, unicodeSize } from "./points.ts";

"use raw";

/** Pages of 64 code points up to the last one that decomposes, U+2FA1D, rounded for what comes after them. */
const UNICODE_PAGES = 3056;
const UNICODE_BLOCKS = 16 + UNICODE_PAGES;
const UNICODE_CLASS = 0x8000;

/** Writes what a code point has in its block, which is made at its first one. Gives how many blocks there are. */
function unicodeMark(table: number, code: number, value: number, blocks: number): number {
  const page = 16 + (code >> 6);
  let block = mem.readU8(table, page), made = blocks;
  if (block === 0) {
    block = made;
    made = made + 1;
    mem.writeU8(table, page, block);
  }
  mem.writeU16(table, UNICODE_BLOCKS + ((block << 6) + (code & 63)) * 2, value);
  return made;
}

/** What `table` has for `code`: 0 is nothing. */
export function unicodeEntry(table: number, code: number): number {
  const page = code >> 6;
  if (page >= UNICODE_PAGES) return 0;
  return mem.readU16(table, UNICODE_BLOCKS + ((mem.readU8(table, 16 + page) << 6) + (code & 63)) * 2);
}

/** How many bytes the table of `packed` takes, with room for `most` blocks. */
function ntsc_unicode_table_bytes(packed: ptr, most: i32): i32 {
  packedOpen(packed);
  const size = packedNext();
  return UNICODE_BLOCKS + most * 128 + size * 8 + 8 + packedNext() * 4;
}
abi.c(ntsc_unicode_table_bytes);

/** Lays out at `table` the table of `packed`, with room for `most` blocks; the first of them stays empty. */
function ntsc_unicode_lay_out(packed: ptr, table: ptr, most: i32): void {
  packedOpen(packed);
  const size = packedNext(), total = packedNext();
  const runs = UNICODE_BLOCKS + most * 128, targets = runs + size * 8 + 8;
  mem.fill(table, 0, runs);
  mem.writeU32(table, 0, runs);
  mem.writeU32(table, 4, targets);
  mem.writeU32(table, 8, size);
  let run = 0, code = 0, target = 0, near = 0, blocks = 1;
  while (run < size) {
    code = code + packedNext();
    const shape = packedNext();
    let left = shape <= 30 ? shape : 1;
    let count = shape <= 30 ? 1 : shape === 59 ? packedNext() : shape - 30;
    mem.writeU32(table, runs + run * 8, code);
    mem.writeU16(table, runs + run * 8 + 4, target);
    mem.writeU16(table, runs + run * 8 + 6, count);
    while (left > 0) {
      near = packedNear(near);
      mem.writeU32(table, targets + target * 4, near);
      target = target + 1;
      left = left - 1;
    }
    run = run + 1;
    while (count > 0) {
      blocks = unicodeMark(table, code, run, blocks);
      code = code + 1;
      count = count - 1;
    }
  }
  mem.writeU16(table, runs + size * 8 + 4, total);
}
abi.c(ntsc_unicode_lay_out);

/** Adds to the canonical table the combining classes of `packed`. */
function ntsc_unicode_lay_classes(packed: ptr, table: ptr): void {
  packedOpen(packed);
  let blocks = 1, page = 0;
  while (page < UNICODE_PAGES) {
    if (mem.readU8(table, 16 + page) !== 0) blocks = blocks + 1;
    page = page + 1;
  }
  let left = packedNext(), code = 0;
  while (left > 0) {
    code = code + packedNext();
    let count = packedNext();
    const group = packedNext();
    while (count > 0) {
      if (unicodeEntry(table, code) === 0) blocks = unicodeMark(table, code, UNICODE_CLASS + group, blocks);
      code = code + 1;
      count = count - 1;
    }
    left = left - 1;
  }
}
abi.c(ntsc_unicode_lay_classes);

/** Writes at `at` a mark of class `group`, before the marks of a higher class that are there. A number of class 0 is before the first one. */
function unicodeOrder(items: number, at: number, item: number, group: number): void {
  let to = at;
  while ((mem.readU32(items, to * 4 - 4) & 255) > group) {
    mem.writeU32(items, to * 4, mem.readU32(items, to * 4 - 4));
    to = to - 1;
  }
  mem.writeU32(items, to * 4, item);
}

/** Writes the target of `run`, whose first number is `first`, from its place `part` on. */
function unicodeParts(items: number, at: number, target: number, end: number, offset: number, canonical: number): number {
  let to = at, from = target;
  while (from < end) {
    const piece = mem.readU32(from, 0) + offset, group = unicodeEntry(canonical, piece);
    if (group < UNICODE_CLASS) mem.writeU32(items, to * 4, piece * 256);
    else unicodeOrder(items, to, piece * 256 + (group & 255), group & 255);
    to = to + 1;
    from = from + 4;
  }
  return to;
}

/** Writes at `at` what `code` becomes, and gives where the next one goes. `compat` is 0 for the canonical forms. */
function unicodeSplit(items: number, at: number, code: number, canonical: number, compat: number): number {
  let entry = unicodeEntry(canonical, code), run = 0, targets = 0;
  if (entry !== 0 && entry < UNICODE_CLASS) {
    run = canonical + mem.readU32(canonical, 0) + entry * 8 - 8;
    targets = canonical + mem.readU32(canonical, 4);
    const offset = code - mem.readU32(run, 0), start = targets + mem.readU16(run, 4) * 4;
    // Only the first of a canonical pair can be split again, or by the other table; the rest is letters and marks.
    const to = unicodeSplit(items, at, mem.readU32(start, 0) + offset, canonical, compat);
    return unicodeParts(items, to, start + 4, targets + mem.readU16(run, 12) * 4, offset, canonical);
  }
  if (code >= 0xac00 && code <= 0xd7a3) {
    const syllable = code - 0xac00, tail = syllable % 28, rest = syllable % 588;
    mem.writeU32(items, at * 4, (0x1100 + (syllable - rest) / 588) * 256);
    mem.writeU32(items, at * 4 + 4, (0x1161 + (rest - tail) / 28) * 256);
    if (tail === 0) return at + 2;
    mem.writeU32(items, at * 4 + 8, (0x11a7 + tail) * 256);
    return at + 3;
  }
  const group = entry & 255;
  entry = compat === 0 ? 0 : unicodeEntry(compat, code);
  if (entry === 0) {
    if (group === 0) mem.writeU32(items, at * 4, code * 256);
    else unicodeOrder(items, at, code * 256 + group, group);
    return at + 1;
  }
  run = compat + mem.readU32(compat, 0) + entry * 8 - 8;
  targets = compat + mem.readU32(compat, 4);
  return unicodeParts(items, at, targets + mem.readU16(run, 4) * 4, targets + mem.readU16(run, 12) * 4, code - mem.readU32(run, 0), canonical);
}

/** The most that one code point becomes is 18, U+FDFA. */
const UNICODE_MOST = 20;

/** Decomposes the bytes from `start` to `end`, or as many as there is room for in `limit` numbers, and leaves how many they were in the head. */
function ntsc_unicode_lay(items: ptr, first: i32, start: ptr, end: ptr, limit: i32): i32 {
  const canonical = mem.readUsize(items, -32), compat = mem.readUsize(items, -24);
  let to = first, at = start;
  while (at < end && to + UNICODE_MOST <= limit) {
    const lead = mem.readU8(at, 0);
    if (lead < 0x80) {
      mem.writeU32(items, to * 4, lead * 256);
      at = at + 1;
      to = to + 1;
    } else {
      const code = unicodePoint(at);
      at = at + unicodeSize(code);
      to = unicodeSplit(items, to, code, canonical, compat);
    }
  }
  mem.writeU32(items, -16, at - start);
  return to;
}
abi.c(ntsc_unicode_lay);
