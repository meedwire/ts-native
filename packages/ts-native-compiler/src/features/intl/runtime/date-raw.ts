/**
 * Writes a day and a time in a language, on machine words. `line` is the pattern that the compiler wrote (`features/intl/date.ts`), up to a line feed: a byte
 * with the kind of the part, a letter that says the field and how it is written (none for a piece of text), and the names, each one after
 * a byte that says how many it has, plus 32.
 */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";

"use raw";

/** Where each thing is in the room: the text, then where each part starts, with its kind. */
const PARTS = 512;
const LITERAL = 2;

function digits(at: number, value: number, least: number): number {
  let size = value > 999 ? 4 : value > 99 ? 3 : value > 9 ? 2 : 1, rest = value;
  while (size < 7 && (size === 4 && value > 9999 || size === 5 && value > 99999)) size = size + 1;
  if (size < least) size = least;
  let left = size;
  while (left > 0) {
    left = left - 1;
    const tens = rest / 10 | 0;
    mem.writeU8(at, left, 48 + (rest - tens * 10));
    rest = tens;
  }
  return at + size;
}

/** Whether the letter at `at` is the narrow space (U+202F) of the ICU: `formatToParts` has it, and `format` writes a common one, as V8 does. */
function isNarrowSpace(at: number): number {
  return mem.readU8(at, 0) === 0xe2 && mem.readU8(at, 1) === 0x80 && mem.readU8(at, 2) === 0xaf ? 1 : 0;
}

/** Writes the moment at `days` days from 1970 and `clock` seconds of its day; how many bytes the text has. The parts go too when `withParts` is 1. */
export function ntsc_intl_date_write(line: ptr, room: ptr, days: i32, clock: i32, withParts: i32): i32 {
  // The days from the 1st of March of the year -320000, where every moment of a Date is a number without sign; 146097 are the days of 400 years.
  const from = days + 719468 + 146097 * 800, era = from / 146097 | 0, ofEra = from - era * 146097;
  const yearOfEra = (ofEra - (ofEra / 1460 | 0) + (ofEra / 36524 | 0) - (ofEra / 146096 | 0)) / 365 | 0, ofYear = ofEra - (365 * yearOfEra + (yearOfEra / 4 | 0) - (yearOfEra / 100 | 0));
  const shifted = (5 * ofYear + 2) / 153 | 0, day = ofYear - ((153 * shifted + 2) / 5 | 0) + 1, month = shifted < 10 ? shifted + 2 : shifted - 10;
  const sinceStart = yearOfEra + era * 400 + (month < 2 ? 1 : 0);
  // There is no year 0: the one before 1 is 1 again, of the other era.
  const year = sinceStart > 320000 ? sinceStart - 320000 : 320001 - sinceStart;
  // The 1st of January of 1970 was a Thursday, and 146097 days are whole weeks.
  const weekday = (from + 3) % 7, hour = clock / 3600 | 0, minute = (clock - hour * 3600) / 60 | 0, second = clock - hour * 3600 - minute * 60;
  let at = line, out = room, part = room + PARTS, kind = mem.readU8(at, 0);
  while (kind !== 10) {
    if (withParts === 1) {
      mem.writeU32(part, 0, (kind << 16) | (out - room));
      part = part + 4;
    }
    at = at + 1;
    if (kind === LITERAL) {
      let byte = mem.readU8(at, 0);
      while (byte > 11) {
        if (withParts === 0 && byte === 0xe2 && isNarrowSpace(at) === 1) {
          byte = 32;
          at = at + 2;
        }
        mem.writeU8(out, 0, byte);
        out = out + 1;
        at = at + 1;
        byte = mem.readU8(at, 0);
      }
    } else {
      const letter = mem.readU8(at, 0), small = letter | 32;
      at = at + 1;
      // a, b and w: a name of a list.
      if (small === 97 || small === 98 || small === 119) {
        const count = small === 97 ? 2 : small === 98 ? 12 : 7, wanted = count - (small === 97 ? (hour < 12 ? 0 : 1) : small === 98 ? month : weekday);
        let left = count;
        while (left > 0) {
          let size = mem.readU8(at, 0) - 32;
          at = at + 1;
          if (left !== wanted) at = at + size;
          else {
            while (size > 0) {
              let byte = mem.readU8(at, 0);
              if (withParts === 0 && byte === 0xe2 && isNarrowSpace(at) === 1) {
                byte = 32;
                at = at + 2;
                size = size - 2;
              }
              mem.writeU8(out, 0, byte);
              out = out + 1;
              at = at + 1;
              size = size - 1;
            }
          }
          left = left - 1;
        }
      } else {
        let value = second;
        if (small === 121) value = letter === small ? year : year % 100;
        else if (small === 109) value = month + 1;
        else if (small === 100) value = day;
        else if (small === 105) value = minute;
        else if (small === 104) value = hour % 12 === 0 ? 12 : hour % 12;
        else if (small === 116) value = hour;
        else if (small === 107) value = hour === 0 ? 24 : hour;
        out = digits(out, value, letter === small ? 1 : 2);
      }
    }
    kind = mem.readU8(at, 0);
  }
  if (withParts === 1) mem.writeU32(part, 0, out - room);
  return out - room;
}
abi.c(ntsc_intl_date_write);
