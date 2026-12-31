/**
 * `Intl.NumberFormat` and `n.toLocaleString(…)`: the only writer of numbers in a language. What it needs of the language and of the options comes in
 * `form`, a text that the compiler writes for each call (`features/intl/number.ts`): a line for each language and currency that the call may have, which
 * `number-raw.ts` reads where it is.
 * The digits are the shortest ones that give the number back, rounded half away from zero, as the ICU does (`toFixed` rounds the exact value instead).
 */
import { foreign, type f64, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_string_byte_length_native, __ntsc_string_data_address_native, __ntsc_string_from_bytes_native, __ntsc_string_seal_native } from "native:ts";
import { __ntsc_number_format } from "../../globals/runtime/number-format.ts";
import "./number-raw.ts";

export type __NtscIntlNumberPartType = "minusSign" | "plusSign" | "currency" | "literal" | "integer" | "group" | "decimal" | "fraction" | "percentSign" | "compact" | "nan" | "infinity";
interface __NtscIntlNumberPart {
  type: __NtscIntlNumberPartType;
  value: string;
}

const __ntsc_intl_c = foreign.lib("c");
const __ntsc_intl_whole = __ntsc_intl_c.fn<(high: i32, low: i32, room: ptr) => i32>("ntsc_intl_whole");
const __ntsc_intl_digits = __ntsc_intl_c.fn<(text: ptr, size: i32, line: ptr, most: i32, room: ptr) => i32>("ntsc_intl_digits");
const __ntsc_intl_write = __ntsc_intl_c.fn<(line: ptr, room: ptr, digits: ptr, count: i32, point: i32, name: i32, how: i32, least: i32) => i32>("ntsc_intl_write");

// The digits, the text (309 digits before the point with 102 separators of two bytes, 100 after it, and the currency) and the parts. Nobody else has it.
const __NTSC_INTL_ROOM = 2048;
const __NTSC_INTL_DIGITS_END = 32;
export const __NTSC_INTL_TEXT = 64;
export const __NTSC_INTL_PARTS = 1088;
let __ntsc_intl_room_text = "";
let __ntsc_intl_room = 0;

/** One of the two limits of digits: what is written, cut to a whole number, or -1. */
function __ntsc_intl_limit(value: number | undefined, name: string): number {
  if (value === undefined) return -1;
  if (!(value >= 0 && value <= 100)) throw new RangeError(name + " value is out of range.");
  return Math.floor(value);
}

export class __NtscIntlNumber {
  form: string;
  locale: string;
  currency: string;
  least: number | undefined;
  most: number | undefined;
  /** Where the line of the language is in the form. */
  line: number;
  minimum: number;
  /** -1 is a whole number, or two digits: a short number with neither limit written. */
  maximum: number;
  /** What turns the last digit that is written into the one of the units, or 0 when that is only known with the digits. */
  power: number;
  bound: ((value: number) => string) | null;

  constructor(form: string, locale: string, currency: string, least: number | undefined, most: number | undefined) {
    this.form = form;
    this.locale = locale;
    this.currency = currency;
    this.least = least;
    this.most = most;
    this.bound = null;
    const name = "\n" + locale + " " + currency + "\t", line = form.byteIndexOf(name, 0) + name.byteLength;
    this.line = __ntsc_string_data_address_native(form) + line;
    const usualLeast = form.byteAt(line + 3) - 48, usualMost = form.byteAt(line + 4) - 48, isShort = form.byteAt(form.byteIndexOf("\n", line) - 1) !== 9;
    let minimum = __ntsc_intl_limit(least, "minimumFractionDigits"), maximum = __ntsc_intl_limit(most, "maximumFractionDigits");
    const isFree = isShort && minimum < 0 && maximum < 0;
    if (minimum < 0) minimum = maximum >= 0 && maximum < usualLeast ? maximum : usualLeast;
    if (maximum < 0) maximum = usualMost > minimum ? usualMost : minimum;
    if (minimum > maximum) throw new RangeError("maximumFractionDigits value is out of range.");
    this.minimum = isFree ? 0 : minimum;
    this.maximum = isFree ? -1 : maximum;
    let power = 0;
    if (!isShort && maximum <= 13) {
      power = form.byteAt(line + 5) === 49 ? 100 : 1;
      for (let index = 0; index < maximum; index++) power *= 10;
    }
    this.power = power;
  }
}

/** The last ones that `toLocaleString` made: the same call in a loop reads its form once. */
const __NTSC_INTL_KEPT = 8;
const __ntsc_intl_numbers: __NtscIntlNumber[] = [];
let __ntsc_intl_next = 0;

function __ntsc_intl_number_kept(form: string, locale: string, currency: string, least: number | undefined, most: number | undefined): __NtscIntlNumber {
  for (let index = 0; index < __ntsc_intl_numbers.length; index++) {
    const one = __ntsc_intl_numbers[index]!;
    if (one.form === form && one.locale === locale && one.currency === currency && one.least === least && one.most === most) return one;
  }
  const made = new __NtscIntlNumber(form, locale, currency, least, most);
  if (__ntsc_intl_numbers.length < __NTSC_INTL_KEPT) __ntsc_intl_numbers.push(made);
  else {
    __ntsc_intl_numbers[__ntsc_intl_next] = made;
    __ntsc_intl_next = (__ntsc_intl_next + 1) % __NTSC_INTL_KEPT;
  }
  return made;
}

/**
 * `v` times `power`, rounded to a whole number, or -1 when the product, exact but for half of its last bit, cannot tell the side of the half it is on:
 * then it takes the shortest digits of the number.
 */
function __ntsc_intl_rounded(v: f64, power: f64): number {
  const scaled = v * power;
  if (scaled >= 1000000000000000) return -1;
  const whole = Math.floor(scaled), beyond = scaled - whole - 0.5, doubt = scaled * 2.220446049250313e-16;
  if (beyond <= doubt && -beyond <= doubt) return -1;
  return beyond > 0 ? whole + 1 : whole;
}

/** Writes the number in the room; how many bytes it has. `how` is 8 to have the parts too. */
export function __ntsc_intl_number_write(format: __NtscIntlNumber, x: number, how: number): number {
  if (__ntsc_intl_room === 0) {
    __ntsc_intl_room_text = __ntsc_string_from_bytes_native(0, __NTSC_INTL_ROOM);
    __ntsc_intl_room = __ntsc_string_data_address_native(__ntsc_intl_room_text);
  }
  const { line, power, maximum, minimum } = format, room = __ntsc_intl_room;
  if (x !== x) return __ntsc_intl_write(line, room, room, 0, 0, 0, how + 2, 0);
  const negative = x < 0 || x === 0 && 1 / x < 0, magnitude = negative ? -x : x, signed = negative ? how + 1 : how;
  if (magnitude === Infinity) return __ntsc_intl_write(line, room, room, 0, 0, 0, signed + 4, 0);
  const whole = power === 0 ? -1 : __ntsc_intl_rounded(magnitude, power);
  if (whole >= 0) {
    const high = Math.floor(whole / 10000000), count = __ntsc_intl_whole(high, whole - high * 10000000, room);
    return __ntsc_intl_write(line, room, room + __NTSC_INTL_DIGITS_END - count, count, count - maximum, 0, signed, minimum);
  }
  const text = __ntsc_number_format(magnitude, "0"), read = __ntsc_intl_digits(__ntsc_string_data_address_native(text), __ntsc_string_byte_length_native(text), line, maximum, room);
  return __ntsc_intl_write(line, room, room, read & 31, (read >> 5 & 1023) - 512, read >> 15, signed, minimum);
}

/** Where the room is, after a number was written in it. */
export function __ntsc_intl_room_address(): number {
  return __ntsc_intl_room;
}

function __ntsc_intl_text(from: number, size: number): string {
  return __ntsc_string_seal_native(__ntsc_string_from_bytes_native(__ntsc_intl_room + __NTSC_INTL_TEXT + from, size));
}

export function __ntsc_intl_number_format(format: __NtscIntlNumber, x: number): string {
  return __ntsc_intl_text(0, __ntsc_intl_number_write(format, x, 0));
}

export function __ntsc_intl_number_new(form: string, locale: string, currency: string, least: number | undefined, most: number | undefined): __NtscIntlNumber {
  return new __NtscIntlNumber(form, locale, currency, least, most);
}

export function __ntsc_intl_number_text(x: number, form: string, locale: string, currency: string, least: number | undefined, most: number | undefined): string {
  return __ntsc_intl_number_format(__ntsc_intl_number_kept(form, locale, currency, least, most), x);
}

/** What the numbers of `number-raw.ts` are, from 1; tab and new line are not of a part. */
function __ntsc_intl_number_kind(kind: number): __NtscIntlNumberPartType {
  switch (kind) {
    case 1: return "currency";
    case 2: return "literal";
    case 3: return "minusSign";
    case 4: return "plusSign";
    case 5: return "group";
    case 6: return "decimal";
    case 7: return "percentSign";
    case 8: return "compact";
    case 11: return "integer";
    case 12: return "fraction";
    case 13: return "nan";
    default: return "infinity";
  }
}

export function __ntsc_intl_number_parts(format: __NtscIntlNumber, x: number): __NtscIntlNumberPart[] {
  const size = __ntsc_intl_number_write(format, x, 8), parts: __NtscIntlNumberPart[] = [];
  let at = __ntsc_intl_room + __NTSC_INTL_PARTS, start = 0;
  while (start < size) {
    const kind = mem.readU32(at, 0) >> 16;
    at += 4;
    const end = mem.readU32(at, 0) & 65535;
    parts.push({ type: __ntsc_intl_number_kind(kind), value: __ntsc_intl_text(start, end - start) });
    start = end;
  }
  return parts;
}

/** `format.format` read as a function (`prices.map(money.format)`), always the same one, as in JavaScript. */
export function __ntsc_intl_number_bound(format: __NtscIntlNumber): (value: number) => string {
  const { bound } = format;
  if (bound !== null) return bound;
  const made = (value: number): string => __ntsc_intl_number_format(format, value);
  format.bound = made;
  return made;
}
