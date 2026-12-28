/**
 * What `\p{…}` asks of a character, on the table of `unicode-properties.ts` laid out in 20 KB: the category of each one, the pictures, and the
 * letters that are the same when the case does not matter. Machine words, as said in `packed.ts`.
 */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { packedNext, packedOpen } from "../../string/runtime/packed.ts";

"use raw";

/** The head of the table: how many there are of each thing, and then the category of the first 256 characters. */
const PROPERTY_RUNS = 0;
const PROPERTY_PICTURES = 4;
const PROPERTY_PAIRS = 8;
const PROPERTY_SETS = 12;
const PROPERTY_LATIN = 16;
/** One number for each run of a category: where it starts * 32 + category. */
const PROPERTY_RUNS_AT = 272;

/** How many bytes the table of `packed` takes. */
function ntsc_regexp_table_bytes(packed: ptr): i32 {
  packedOpen(packed);
  const runs = packedNext(), pictures = packedNext(), pairs = packedNext();
  return PROPERTY_RUNS_AT + runs * 4 + pictures * 4 + pairs * 12 + packedNext() * 4;
}
abi.c(ntsc_regexp_table_bytes);

/** Lays out at `table` the table of `packed`. */
function ntsc_regexp_lay_out(packed: ptr, table: ptr): void {
  packedOpen(packed);
  const runs = packedNext(), pictures = packedNext(), pairs = packedNext(), sets = packedNext();
  mem.writeU32(table, PROPERTY_RUNS, runs);
  mem.writeU32(table, PROPERTY_PICTURES, pictures);
  mem.writeU32(table, PROPERTY_PAIRS, pairs);
  mem.writeU32(table, PROPERTY_SETS, sets);
  let to = table + PROPERTY_RUNS_AT, code = 0, left = runs;
  while (left > 0) {
    const head = packedNext(), kind = head % 30, count = head < 30 ? 1 : head < 60 ? 2 : packedNext();
    mem.writeU32(to, 0, code * 32 + kind);
    let latin = code;
    while (latin < 256 && latin < code + count) {
      mem.writeU8(table, PROPERTY_LATIN + latin, kind);
      latin = latin + 1;
    }
    code = code + count;
    to = to + 4;
    left = left - 1;
  }
  left = pictures;
  code = 0;
  while (left > 0) {
    code = code + packedNext();
    mem.writeU32(to, 0, code);
    to = to + 4;
    left = left - 1;
  }
  left = pairs;
  code = 0;
  while (left > 0) {
    code = code + packedNext();
    mem.writeU32(to, 0, code);
    mem.writeU32(to, 4, packedNext());
    mem.writeU32(to, 8, packedNext());
    to = to + 12;
    left = left - 1;
  }
  left = sets;
  while (left > 0) {
    mem.writeU32(to, 0, packedNext());
    to = to + 4;
    left = left - 1;
  }
}
abi.c(ntsc_regexp_lay_out);

/** How many of the `count` numbers at `list`, which go up, are less than `limit`. */
function propertyBefore(list: number, count: number, limit: number): number {
  let low = 0, high = count;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (mem.readU32(list, middle * 4) < limit) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Whether `code` is of one of the categories of `mask`, or of `pictures`: 1 for the characters that are Extended_Pictographic, 2 for the others. */
function propertyHolds(table: number, code: number, mask: number, pictures: number): number {
  const runs = table + PROPERTY_RUNS_AT, size = mem.readU32(table, PROPERTY_RUNS);
  if (mask !== 0) {
    const kind = code < 256 ? mem.readU8(table, PROPERTY_LATIN + code) : mem.readU32(runs, (propertyBefore(runs, size, (code + 1) * 32) - 1) * 4) & 31;
    if (((mask >> kind) & 1) === 1) return 1;
  }
  if (pictures === 0) return 0;
  const inside = propertyBefore(runs + size * 4, mem.readU32(table, PROPERTY_PICTURES), code + 1) & 1;
  return (inside === 1 ? pictures : pictures >> 1) & 1;
}

/** As `propertyHolds`; with `fold`, whether `code` or a letter that differs from it only in case is one of them. */
function ntsc_regexp_has(table: ptr, code: i32, mask: i32, pictures: i32, fold: i32): i32 {
  if (propertyHolds(table, code, mask, pictures) === 1) return 1;
  if (fold === 0) return 0;
  // The letters of ASCII; what else is the same as `k` and `s` has the category of one of the two.
  if (code < 128) return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) ? propertyHolds(table, code < 97 ? code + 32 : code - 32, mask, pictures) : 0;
  let at = table + PROPERTY_RUNS_AT + (mem.readU32(table, PROPERTY_RUNS) + mem.readU32(table, PROPERTY_PICTURES)) * 4;
  const sets = at + mem.readU32(table, PROPERTY_PAIRS) * 12, end = sets + mem.readU32(table, PROPERTY_SETS) * 4;
  while (at < sets) {
    const first = mem.readU32(at, 0), shape = mem.readU32(at, 4), distance = mem.readU32(at, 8), step = shape % 2 + 1, last = first + ((shape >> 1) - 1) * step;
    if (code >= first && code <= last && (code - first) % step === 0) return propertyHolds(table, code + distance, mask, pictures);
    if (code >= first + distance && code <= last + distance && (code - first - distance) % step === 0) return propertyHolds(table, code - distance, mask, pictures);
    at = at + 12;
  }
  while (at < end) {
    const next = at + 4 + mem.readU32(at, 0) * 4;
    let one = at + 4, found = 0, holds = 0;
    while (one < next) {
      const letter = mem.readU32(one, 0);
      if (letter === code) found = 1;
      if (propertyHolds(table, letter, mask, pictures) === 1) holds = 1;
      one = one + 4;
    }
    if (found === 1) return holds;
    at = next;
  }
  return 0;
}
abi.c(ntsc_regexp_has);
