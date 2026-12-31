/** The ñ of `spanish.ts`: among the letters of Latin-1, and in a text decomposed by `canonical-raw.ts`. */
import { abi, foreign, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";

"use raw";

/** The marks over a letter, in the order of the combining classes that the table has, and the tilde, U+0303, which is one of them. */
const ABOVE = 51;
const TILDE = 0x30333;

const spanishC = foreign.lib("c");
const collateSimple = spanishC.fn<(one: ptr, oneEnd: ptr, two: ptr, twoEnd: ptr, ranks: ptr, mode: i32) => i32>("ntsc_collate_simple");

/** Makes at `to`, from the ranks and marks of `collate-raw.ts` for the 256 letters of Latin-1, the ones of Spanish: ñ is a letter of its own, and what is after n goes one further. */
function ntsc_intl_spanish_ranks(ranks: ptr, to: ptr): void {
  const last = mem.readU8(ranks, 110);
  let at = 0;
  while (at < 256) {
    const rank = mem.readU8(ranks, at);
    mem.writeU8(to, at, rank > last && rank < 127 ? rank + 1 : rank);
    mem.writeU8(to, 256 + at, mem.readU8(ranks, 256 + at));
    at = at + 1;
  }
  mem.writeU8(to, 0xd1, last + 1);
  mem.writeU8(to, 0xf1, last + 1);
  mem.writeU8(to, 256 + 0xd1, mem.readU8(ranks, 256 + 78));
  mem.writeU8(to, 256 + 0xf1, mem.readU8(ranks, 256 + 110));
}
abi.c(ntsc_intl_spanish_ranks);

/**
 * `ntsc_collate_simple` with the ranks of Spanish: 0, 1 when `one` is before, 2 when it is after, or 3 when it takes the other way. That is so too when the first of the
 * two may have an n where the other has ñ, and be a ñ as well, with U+0303 alone after it. Two letters of a to z that differ, the first of them not n, need no search.
 */
function ntsc_intl_spanish_simple(one: ptr, oneEnd: ptr, two: ptr, twoEnd: ptr, ranks: ptr, mode: i32): i32 {
  const answer = collateSimple(one, oneEnd, two, twoEnd, ranks, mode);
  if (answer === 0 || answer === 3) return answer;
  let at = answer === 1 ? one : two;
  const end = answer === 1 ? oneEnd : twoEnd;
  if (at === end) return answer;
  const letter = mem.readU8(at, 0) | 32, other = mem.readU8(answer === 1 ? two : one, 0) | 32;
  if (letter !== other && letter !== 110 && letter >= 97 && letter <= 122 && other >= 97 && other <= 122) return answer;
  while (at < end) {
    if (mem.readU8(at, 0) === 0xcc && mem.readU8(at, 1) === 0x83) return 3;
    at = at + 1;
  }
  return answer;
}
abi.c(ntsc_intl_spanish_simple);

/** Writes U+FFFF in the place of the tilde of each n from `first` to `end`, before the marks from under the letter; a mark over it before the tilde keeps the n. */
function ntsc_intl_enye(items: ptr, first: i32, end: i32): void {
  let at = first;
  while (at < end) {
    if ((mem.readU32(items, at * 4) | 0x2000) === 0x6e00) {
      let mark = at + 1;
      while (mark < end && (mem.readU32(items, mark * 4) & 255) !== 0 && (mem.readU32(items, mark * 4) & 255) < ABOVE) mark = mark + 1;
      if (mark < end && mem.readU32(items, mark * 4) === TILDE) {
        while (mark > at + 1) {
          mem.writeU32(items, mark * 4, mem.readU32(items, mark * 4 - 4));
          mark = mark - 1;
        }
        mem.writeU32(items, mark * 4, 0xffff00);
      }
    }
    at = at + 1;
  }
}
abi.c(ntsc_intl_enye);
