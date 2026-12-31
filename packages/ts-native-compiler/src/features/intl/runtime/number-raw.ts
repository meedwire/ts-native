/**
 * Writes a number in a language, on machine words. `line` is what the compiler wrote for the language and the options (`features/intl/number.ts`): six
 * letters (signs, first group, whole digits, the two usual limits of the digits after the point, percent) and then fields, each ended by a tab: decimal
 * point, separator of groups, minus, plus, before the number, before what has no digits, after it, and the short names (`|33 mil`: from 10^3, divided by
 * 10^3). In a field a byte under 9 starts a part of the text and says its kind; `formatToParts` asks for them, and in the text they are not.
 */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";

"use raw";

const DECIMAL = 7;
/** Where each thing is in the room: the digits end at 32 or start at 0, then the text, then where each part starts, with its kind. */
const DIGITS_END = 32;
/** Where the next part goes, from the start of the room, or 0 when nobody asked for them. */
const NEXT = 48;
const TEXT = 64;
const PARTS = 1088;
const INTEGER = 11;
const FRACTION = 12;
const NAN = 13;
const INFINITE = 14;
const NEGATIVE = 1;
const IS_NAN = 2;
const IS_INFINITE = 4;
const WITH_PARTS = 8;

/** A part of `kind` starts at `at`. */
function startPart(room: number, kind: number, at: number): void {
  const next = mem.readU32(room, NEXT);
  if (next === 0) return;
  mem.writeU32(room, next, (kind << 16) | (at - room - TEXT));
  mem.writeU32(room, NEXT, next + 4);
}

/** Writes the field that starts at `from`, up to its end, and gives where the next text goes. */
function put(room: number, to: number, from: number): number {
  let at = from, out = to, byte = mem.readU8(at, 0);
  while (byte !== 9 && byte !== 10 && byte !== 124) {
    if (byte < 9) startPart(room, byte, out);
    else {
      mem.writeU8(out, 0, byte);
      out = out + 1;
    }
    at = at + 1;
    byte = mem.readU8(at, 0);
  }
  return out;
}

function next(field: number): number {
  let at = field;
  while (mem.readU8(at, 0) !== 9) at = at + 1;
  return at + 1;
}

function shortNames(line: number): number {
  let at = line + DECIMAL, left = 7;
  while (left > 0) {
    at = next(at);
    left = left - 1;
  }
  return at;
}

/** The power of ten of a letter of a short name. */
function power(letter: number): i32 {
  return letter > 57 ? letter - 87 : letter - 48;
}

/** The last of the short names from `names` that a number of `point` digits before the point has, or 0. */
function shortName(names: number, point: i32): number {
  let at = names, found = 0;
  while (mem.readU8(at, 0) === 124) {
    if (point > power(mem.readU8(at, 1))) found = at;
    at = at + 1;
    while (mem.readU8(at, 0) !== 124 && mem.readU8(at, 0) !== 10) at = at + 1;
  }
  return found;
}

/** Writes the digits of `value` before `end`, at least `least` of them, and gives where they start. */
function digitsBefore(value: number, least: number, end: number): number {
  let rest = value, at = end;
  while (rest > 0 || end - at < least) {
    const tens = rest / 10 | 0;
    at = at - 1;
    mem.writeU8(at, 0, 48 + (rest - tens * 10));
    rest = tens;
  }
  return at;
}

/** The digits of `high` * 10^7 + `low` up to the end of their place in `room`; how many they are. */
export function ntsc_intl_whole(high: i32, low: i32, room: ptr): i32 {
  const end = room + DIGITS_END;
  return end - digitsBefore(high, 0, digitsBefore(low, high > 0 ? 7 : 0, end));
}
abi.c(ntsc_intl_whole);

/**
 * The digits of the number that the `size` bytes at `text` say (`123.45`, `1e+21`), rounded half up to `most` after the point (-1: a whole number, or two
 * digits), at the start of `room`. Gives how many they are, 32 times where the point goes (from -512) and 32768 times where the short name is in the line.
 */
export function ntsc_intl_digits(text: ptr, size: i32, line: ptr, most: i32, room: ptr): i32 {
  const end = text + size, names = shortNames(line);
  // Compared with their sign: a number that is not declared so is a word without one.
  let count: i32 = 0, point: i32 = 0;
  let at = text, seen = 0;
  while (at < end) {
    const byte = mem.readU8(at, 0);
    at = at + 1;
    if (byte === 46) seen = 1;
    else if (byte === 101) {
      const down = mem.readU8(at, 0) === 45;
      let exponent: i32 = 0;
      at = at + 1;
      while (at < end) {
        exponent = exponent * 10 + mem.readU8(at, 0) - 48;
        at = at + 1;
      }
      point = down ? point - exponent : point + exponent;
    } else if (count > 0 || byte !== 48) {
      mem.writeU8(room, count, byte);
      count = count + 1;
      if (seen === 0) point = point + 1;
    } else if (seen === 1) point = point - 1;
  }
  if (count === 0) return 512 * 32;
  if (mem.readU8(line, 5) === 49) point = point + 2;
  let name = shortName(names, point);
  const divided: i32 = name === 0 ? 0 : power(mem.readU8(name, 2));
  point = point - divided;
  const keep: i32 = most >= 0 ? point + most : point > 2 ? point : 2;
  if (keep < 0) return 512 * 32;
  if (keep < count) {
    const up = mem.readU8(room, keep) >= 53;
    count = keep;
    if (up) {
      while (count > 0 && mem.readU8(room, count - 1) === 57) count = count - 1;
      if (count > 0) mem.writeU8(room, count - 1, mem.readU8(room, count - 1) + 1);
      else {
        mem.writeU8(room, 0, 49);
        count = 1;
        point = point + 1;
        // `999999` is `1 mi`: it went up to the next name.
        const above = shortName(names, point + divided);
        if (above !== name) {
          name = above;
          point = point + divided - power(mem.readU8(name, 2));
        }
      }
    }
  }
  return count + (point + 512) * 32 + (name === 0 ? 0 : name - line) * 32768;
}
abi.c(ntsc_intl_digits);

/** Writes the number of `count` digits from `digits`, 0.d1d2… * 10^`point`, with at least `least` after the point; how many bytes the text has. */
export function ntsc_intl_write(line: ptr, room: ptr, digits: ptr, many: i32, point: i32, name: i32, how: i32, least: i32): i32 {
  const out = room + TEXT, group = next(line + DECIMAL), minus = next(group), plus = next(minus), before = next(plus), beforeOther = next(before), after = next(beforeOther);
  const signs = mem.readU8(line, 0) - 48;
  let count = many, at = out;
  while (count > 0 && mem.readU8(digits, count - 1) === 48) count = count - 1;
  mem.writeU32(room, NEXT, (how & WITH_PARTS) !== 0 ? PARTS : 0);
  const isNumber = (how & (IS_NAN | IS_INFINITE)) === 0, isZero = (how & IS_INFINITE) === 0 && count === 0;
  // 0 auto, 1 always, 2 never, 3 exceptZero, 4 negative.
  if ((how & NEGATIVE) !== 0) {
    if (signs < 2 || signs > 2 && !isZero) at = put(room, at, minus);
  } else if (signs === 1 || signs === 3 && !isZero) at = put(room, at, plus);
  at = put(room, at, isNumber ? before : beforeOther);
  if (!isNumber) {
    startPart(room, (how & IS_NAN) !== 0 ? NAN : INFINITE, at);
    // `NaN`, and the three bytes of the sign of infinity.
    mem.writeU8(at, 0, (how & IS_NAN) !== 0 ? 78 : 0xe2);
    mem.writeU8(at, 1, (how & IS_NAN) !== 0 ? 97 : 0x88);
    mem.writeU8(at, 2, (how & IS_NAN) !== 0 ? 78 : 0x9e);
    at = at + 3;
  } else {
    const asked: i32 = mem.readU8(line, 2) - 48, real: i32 = count > 0 && point > 0 ? point : 1, whole: i32 = real < asked ? asked : real, first: i32 = mem.readU8(line, 1) - 48;
    const places: i32 = count > 0 && count - point > least ? count - point : least;
    let left: i32 = whole, index: i32 = real - whole;
    startPart(room, INTEGER, at);
    while (left > 0) {
      if (first !== 0 && whole >= 3 + first && left !== whole && left % 3 === 0) {
        at = put(room, at, group);
        startPart(room, INTEGER, at);
      }
      mem.writeU8(at, 0, index >= 0 && point > 0 && index < count ? mem.readU8(digits, index) : 48);
      at = at + 1;
      index = index + 1;
      left = left - 1;
    }
    if (places > 0) {
      at = put(room, at, line + DECIMAL);
      startPart(room, FRACTION, at);
      index = point;
      while (index < point + places) {
        mem.writeU8(at, 0, index >= 0 && index < count ? mem.readU8(digits, index) : 48);
        at = at + 1;
        index = index + 1;
      }
    }
    if (name !== 0) at = put(room, at, line + name + 3);
  }
  at = put(room, at, after);
  if ((how & WITH_PARTS) !== 0) mem.writeU32(room, mem.readU32(room, NEXT), at - out);
  return at - out;
}
abi.c(ntsc_intl_write);
