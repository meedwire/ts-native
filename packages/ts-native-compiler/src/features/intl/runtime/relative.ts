/** `Intl.RelativeTimeFormat`: the number, as `Intl.NumberFormat` writes it, inside the pattern of its unit and category (`relative-raw.ts`). */
import { foreign, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_string_from_bytes_native, __ntsc_string_seal_native } from "native:ts";
import { __ntsc_intl_line } from "./form-line.ts";
import {
  __ntsc_intl_number_new, __ntsc_intl_number_parts, __ntsc_intl_number_write, __ntsc_intl_room_address, __NTSC_INTL_PARTS, __NTSC_INTL_TEXT, type __NtscIntlNumber, type __NtscIntlNumberPartType,
} from "./number.ts";
import { __ntsc_intl_plural_place } from "./plural.ts";
import "./relative-raw.ts";

const __ntsc_intl_relative_piece = foreign.lib("c").fn<(line: ptr, unit: i32, word: i32, place: i32, isGone: i32) => ptr>("ntsc_intl_relative_piece");
const __ntsc_intl_relative_write = foreign.lib("c").fn<(piece: ptr, digits: ptr, size: i32, out: ptr) => i32>("ntsc_intl_relative_write");

type __NtscIntlUnit = "second" | "minute" | "hour" | "day" | "week" | "month" | "quarter" | "year";
type __NtscIntlUnits = __NtscIntlUnit | "seconds" | "minutes" | "hours" | "days" | "weeks" | "months" | "quarters" | "years";
type __NtscIntlRelativePart = { type: "literal"; value: string } | { type: Exclude<__NtscIntlNumberPartType, "literal">; value: string; unit: __NtscIntlUnit };

export class __NtscIntlRelative {
  /** Keeps the line where it is. */
  form: string;
  line: number;
  number: __NtscIntlNumber;

  constructor(form: string, locale: string, numbers: string) {
    this.form = form;
    this.line = __ntsc_intl_line(form, locale);
    this.number = __ntsc_intl_number_new(numbers, locale, "", undefined, undefined);
  }
}

export function __ntsc_intl_relative_new(form: string, locale: string, numbers: string): __NtscIntlRelative {
  return new __NtscIntlRelative(form, locale, numbers);
}

/** The place of the unit, that comes with or without the `s`: the first letter says it, but for minutes and months. */
function __ntsc_intl_unit(unit: __NtscIntlUnits): number {
  switch (unit.byteAt(0)) {
    case 115: return 0;
    case 104: return 2;
    case 100: return 3;
    case 119: return 4;
    case 113: return 6;
    case 121: return 7;
    default: return unit.byteAt(1) === 105 ? 1 : 5;
  }
}

function __ntsc_intl_unit_name(unit: number): __NtscIntlUnit {
  switch (unit) {
    case 0: return "second";
    case 1: return "minute";
    case 2: return "hour";
    case 3: return "day";
    case 4: return "week";
    case 5: return "month";
    case 6: return "quarter";
    default: return "year";
  }
}

/** Where the piece that says the value is: a word when it has one, else a pattern. */
function __ntsc_intl_relative_find(format: __NtscIntlRelative, value: number, unit: number): number {
  const isGone = value < 0 || value === 0 && 1 / value < 0, magnitude = isGone ? -value : value;
  if (!(magnitude < Infinity)) throw new RangeError("Value need to be finite number for Intl.RelativeTimeFormat.prototype.format()");
  // The browsers take 1.004 as 1.
  const hundredths = Math.floor(magnitude * 100 + 0.5), word = hundredths === 0 ? 2 : hundredths === 100 ? (isGone ? 1 : 3) : hundredths === 200 ? (isGone ? 0 : 4) : 5;
  return __ntsc_intl_relative_piece(format.line, unit, word, __ntsc_intl_plural_place(magnitude), isGone ? 1 : 0);
}

/** How many bytes of the piece come before the number, or -1 when it is a word. */
function __ntsc_intl_number_place(piece: number, size: number): number {
  for (let index = 1; index <= size; index++) if (mem.readU8(piece, index) === 35) return index - 1;
  return -1;
}

function __ntsc_intl_bytes(from: number, size: number): string {
  return __ntsc_string_seal_native(__ntsc_string_from_bytes_native(from, size));
}

export function __ntsc_intl_relative_format(format: __NtscIntlRelative, value: number, unit: __NtscIntlUnits): string {
  const piece = __ntsc_intl_relative_find(format, value, __ntsc_intl_unit(unit)), size = mem.readU8(piece) - 32;
  if (__ntsc_intl_number_place(piece, size) < 0) return __ntsc_intl_bytes(piece + 1, size);
  // The whole text goes where the parts of a number would.
  const digits = __ntsc_intl_number_write(format.number, value > 0 ? value : 0 - value, 0), room = __ntsc_intl_room_address(), out = room + __NTSC_INTL_PARTS;
  return __ntsc_intl_bytes(out, __ntsc_intl_relative_write(piece, room + __NTSC_INTL_TEXT, digits, out));
}

export function __ntsc_intl_relative_parts(format: __NtscIntlRelative, value: number, unit: __NtscIntlUnits): __NtscIntlRelativePart[] {
  const place = __ntsc_intl_unit(unit), name = __ntsc_intl_unit_name(place), piece = __ntsc_intl_relative_find(format, value, place), size = mem.readU8(piece) - 32;
  const before = __ntsc_intl_number_place(piece, size), parts: __NtscIntlRelativePart[] = [];
  if (before < 0) return [{ type: "literal", value: __ntsc_intl_bytes(piece + 1, size) }];
  if (before > 0) parts.push({ type: "literal", value: __ntsc_intl_bytes(piece + 1, before) });
  for (const { type, value: written } of __ntsc_intl_number_parts(format.number, value > 0 ? value : 0 - value)) if (type !== "literal") parts.push({ type, value: written, unit: name });
  if (before + 1 < size) parts.push({ type: "literal", value: __ntsc_intl_bytes(piece + before + 2, size - before - 1) });
  return parts;
}
