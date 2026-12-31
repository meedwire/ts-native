/**
 * The pieces of a line of `Intl.RelativeTimeFormat`, on machine words. The line (`features/intl/words.ts`): how many categories the language has, whether
 * there are words too (`numeric: "auto"`), which category each of 204 numbers has, and then for each unit the patterns of what is to come, those of what is
 * gone and the five words, from -2 to 2: each piece after a byte that says how many it has, plus 32.
 */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";

"use raw";

const PIECES = 206;

function pieceAfter(from: number, count: number): number {
  let at = from, left = count;
  while (left > 0) {
    at = at + mem.readU8(at, 0) - 31;
    left = left - 1;
  }
  return at;
}

/** The piece for the unit: the word (0 to 4, or 5 for none) when there is one, else the pattern of the number at `place` of the table, gone or to come. */
export function ntsc_intl_relative_piece(line: ptr, unit: i32, word: i32, place: i32, isGone: i32): ptr {
  const patterns = 2 * (mem.readU8(line, 0) - 48), hasWords = mem.readU8(line, 1) === 49, start = pieceAfter(line + PIECES, unit * (hasWords ? patterns + 5 : patterns));
  if (hasWords && word < 5) {
    const said = pieceAfter(start, patterns + word);
    if (mem.readU8(said, 0) > 32) return said;
  }
  return pieceAfter(start, (isGone === 1 ? patterns / 2 | 0 : 0) + mem.readU8(line, 2 + place) - 48);
}
abi.c(ntsc_intl_relative_piece);

/** Writes the piece with the `size` bytes at `digits` where it has `#`; how many bytes the text has. */
export function ntsc_intl_relative_write(piece: ptr, digits: ptr, size: i32, out: ptr): i32 {
  const end = piece + mem.readU8(piece, 0) - 32;
  let at = piece, to = out;
  while (at < end) {
    at = at + 1;
    const byte = mem.readU8(at, 0);
    if (byte === 35) {
      mem.copy(to, digits, size);
      to = to + size;
    } else {
      mem.writeU8(to, 0, byte);
      to = to + 1;
    }
  }
  return to - out;
}
abi.c(ntsc_intl_relative_write);
