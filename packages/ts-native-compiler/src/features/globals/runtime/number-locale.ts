/**
 * `n.toLocaleString(idioma, { style, currency, minimumFractionDigits, maximumFractionDigits, useGrouping })`, woven only when a source calls it on a
 * number. The languages and currencies are the ones that `features/globals/number-locale.ts` lists; the signs are the ones of the ICU that Node carries.
 * The digits are the shortest ones that give the number back, rounded half away from zero, as the ICU does (`toFixed` rounds the exact value instead).
 */
import {
  __ntsc_string_byte_at_native, __ntsc_string_byte_length_native, __ntsc_string_data_address_native, __ntsc_string_from_bytes_native, __ntsc_string_seal_native,
} from "native:ts";
import { mem } from "native:mem";
import { __ntsc_number_format } from "./number-format.ts";

/** Currencies without cents. */
const __NTSC_LOCALE_WHOLE = "JPY CLP PYG KRW";

function __ntsc_locale_sign(currency: string, portuguese: boolean, american: boolean): string {
  switch (currency) {
    case "BRL": return "R$";
    case "USD": return american ? "$" : "US$";
    case "EUR": return "€";
    case "GBP": return "£";
    case "JPY": return american ? "¥" : "JP¥";
    case "INR": return "₹";
    case "KRW": return "₩";
    case "CNY": return "CN¥";
    case "MXN": return "MX$";
    case "CAD": return "CA$";
    case "NZD": return "NZ$";
    case "AUD": return portuguese ? "AU$" : "A$";
    default: return currency;
  }
}

/** One of the two limits of digits: what is written, cut to a whole number, or `otherwise`. */
function __ntsc_locale_digits(value: number | undefined, otherwise: number, name: string): number {
  if (value === undefined) return otherwise;
  if (!(value >= 0 && value <= 100)) throw new RangeError(name + " value is out of range.");
  return Math.floor(value);
}

// The digits of the number, up to 17, and from __NTSC_LOCALE_OUT the text, which is made in one go: at most 309 digits before the point with 102 spaces of
// two bytes between them, 100 after it, and the currency. The room is a text of this module, which nobody else has.
const __NTSC_LOCALE_OUT = 64;
const __NTSC_LOCALE_ROOM = 1024;
let __ntsc_locale_room = 0;
let __ntsc_locale_room_text = "";
let __ntsc_locale_point = 0;

function __ntsc_locale_init(): void {
  __ntsc_locale_room_text = __ntsc_string_from_bytes_native(0, __NTSC_LOCALE_ROOM);
  __ntsc_locale_room = __ntsc_string_data_address_native(__ntsc_locale_room_text);
}

/** Writes `text` at the address `to`, and gives where the next one goes. */
function __ntsc_locale_put(to: number, text: string): number {
  const size = __ntsc_string_byte_length_native(text);
  for (let index = 0; index < size; index++) mem.writeU8(to, index, __ntsc_string_byte_at_native(text, index));
  return to + size;
}

/** The digits of the text of a number, without the zeros at its start; how many they are, and in `__ntsc_locale_point` where the point goes. */
function __ntsc_locale_read(text: string): number {
  const size = __ntsc_string_byte_length_native(text);
  let count = 0, point = 0, seen = false, index = 0;
  while (index < size) {
    const byte = __ntsc_string_byte_at_native(text, index);
    index += 1;
    if (byte === 46) seen = true;
    else if (byte === 101) {
      const down = __ntsc_string_byte_at_native(text, index) === 45;
      let exponent = 0;
      for (index += 1; index < size; index++) exponent = exponent * 10 + __ntsc_string_byte_at_native(text, index) - 48;
      point += down ? -exponent : exponent;
    } else if (count > 0 || byte !== 48) {
      mem.writeU8(__ntsc_locale_room, count, byte);
      count += 1;
      if (!seen) point += 1;
    } else if (seen) point -= 1;
  }
  __ntsc_locale_point = point;
  return count;
}

/** `grouping`: 0 none, 1 always, 2 as the language does (Portugal only from five digits on). */
export function __ntsc_number_to_locale_string(x: number, locale: string, style: string, currency: string, least: number | undefined, most: number | undefined, grouping: number): string {
  const portuguese = locale.startsWith("pt"), european = locale === "pt-PT", money = style === "currency";
  const cents = money ? (__NTSC_LOCALE_WHOLE.includes(currency) ? 0 : 2) : 0;
  const usualMost = money ? cents : style === "percent" ? 0 : 3;
  let minimum = __ntsc_locale_digits(least, -1, "minimumFractionDigits"), maximum = __ntsc_locale_digits(most, -1, "maximumFractionDigits");
  if (minimum < 0) minimum = maximum >= 0 && maximum < cents ? maximum : cents;
  if (maximum < 0) maximum = usualMost > minimum ? usualMost : minimum;
  if (minimum > maximum) throw new RangeError("maximumFractionDigits value is out of range.");

  if (__ntsc_locale_room === 0) __ntsc_locale_init();
  const digits = __ntsc_locale_room, negative = x < 0 || x === 0 && 1 / x < 0, magnitude = negative ? -x : x;
  // Minus, code of the currency and a space.
  let at = digits + __NTSC_LOCALE_OUT;
  if (negative) at = __ntsc_locale_put(at, "-");
  const sign = money ? __ntsc_locale_sign(currency, portuguese, locale === "en-US" || locale === "en") : "";
  if (money && !european) {
    at = __ntsc_locale_put(at, sign);
    // A code of letters keeps away from the digits.
    if (portuguese || sign === currency && magnitude < Infinity) at = __ntsc_locale_put(at, "\u00a0");
  }
  if (x !== x) at = __ntsc_locale_put(at, "NaN");
  else if (magnitude === Infinity) at = __ntsc_locale_put(at, "∞");
  else {
    // The value is 0.d1d2… * 10^point, with `count` digits.
    let count = __ntsc_locale_read(__ntsc_number_format(magnitude, "0")), point = __ntsc_locale_point + (style === "percent" ? 2 : 0);
    const keep = point + maximum;
    if (keep < 0) count = 0;
    else if (keep < count) {
      count = keep;
      if (mem.readU8(digits, keep) >= 53) {
        while (count > 0 && mem.readU8(digits, count - 1) === 57) count -= 1;
        if (count > 0) mem.writeU8(digits, count - 1, mem.readU8(digits, count - 1) + 1);
        else {
          mem.writeU8(digits, 0, 49);
          count = 1;
          point += 1;
        }
      }
    }
    while (count > 0 && mem.readU8(digits, count - 1) === 48) count -= 1;
    const whole = count > 0 && point > 0 ? point : 1, places = count > 0 && count - point > minimum ? count - point : minimum;
    const grouped = grouping !== 0 && whole > 3 && !(grouping === 2 && european && whole < 5), between = european ? "\u00a0" : portuguese ? "." : ",";
    let left = whole;
    for (let index = 0; index < whole; index++) {
      if (grouped && index > 0 && left % 3 === 0) at = __ntsc_locale_put(at, between);
      mem.writeU8(at, 0, point > 0 && index < count ? mem.readU8(digits, index) : 48);
      at += 1;
      left -= 1;
    }
    if (places > 0) {
      mem.writeU8(at, 0, portuguese ? 44 : 46);
      at += 1;
    }
    for (let index = 0; index < places; index++) {
      const from = point + index;
      mem.writeU8(at, 0, from >= 0 && from < count ? mem.readU8(digits, from) : 48);
      at += 1;
    }
  }
  if (style === "percent") at = __ntsc_locale_put(at, "%");
  if (money && european) at = __ntsc_locale_put(__ntsc_locale_put(at, "\u00a0"), sign);
  const start = digits + __NTSC_LOCALE_OUT;
  return __ntsc_string_seal_native(__ntsc_string_from_bytes_native(start, at - start));
}
