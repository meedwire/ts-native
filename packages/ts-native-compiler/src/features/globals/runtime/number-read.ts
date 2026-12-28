/**
 * Text to number, correctly rounded: the double nearest to the written value, ties to even, as IEEE 754 and every JavaScript engine do. The one
 * copy that Number(), parseFloat, parseInt, unary `+` and JSON.parse share.
 *
 * Three steps, each only when the one before cannot answer:
 * 1. digits that fit 2^53 and a power of ten up to 10^22 are both exact in a double, so one operation rounds once (Clinger, 1990);
 * 2. the first 30 digits as a sum of two doubles (Dekker's exact products), about 100 bits: the answer stands when the known error cannot move it
 *    to another double (Ziv's rounding test);
 * 3. the written value against the middle between two doubles, in exact integers (limbs.ts).
 */
import { __ntsc_array_push_native, __ntsc_array_set_native, __ntsc_string_byte_at_native } from "native:ts";
import { __NTSC_FMT_BASE, __ntsc_fmt_big, __ntsc_fmt_compare, __ntsc_fmt_mul_pow10, __ntsc_fmt_mul_pow2, __ntsc_fmt_mul_small } from "./limbs.ts";

const __NTSC_READ_POWERS_OF_TEN = [
  1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11,
  1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22,
];

/** Below this another digit still fits 2^53. */
export const __NTSC_READ_ROOM = 900719925474099;

const __NTSC_READ_TWO_52 = 4503599627370496;
const __NTSC_READ_TWO_53 = 9007199254740992;
// 2^200 and 2^-200 keep step 2 away from both ends of the double's range, where a product is not exact.
const __NTSC_READ_TWO_200 = 1.6069380442589903e60;
const __NTSC_READ_TWO_MINUS_200 = 6.223015277861142e-61;
/** 2^-90: the error of step 2 is below 2^-95 (up to 15 products or quotients, and what is left out past 30 digits). */
const __NTSC_READ_ERROR = 8.077935669463161e-28;
// What step 2 leaves for step 3: a double close to the value, and the power of ten where its digits begin.
let near = 0;
let lastPower = 0;
/** The middle between two doubles has at most 767 digits: past this many only "is there anything else?" matters. */
const __NTSC_READ_DIGITS = 800;

// Step 2 is two functions of numbers and bytes alone, and without the prefix of the runtime: the compiler then keeps their numbers in registers, where
// a general function makes an object of every double.

/** 10^power, exact up to 22. */
function tenTo(power: number): number {
  let out = 1;
  for (let left = power; left > 0; left--) out *= 10;
  return out;
}

/** (first * 10^scale + second) * 10^power as high + low, and the double when its rounding is certain; if not, -1. The double near it is in `near`. */
function roundOnce(first: number, second: number, scale: number, power: number, away: number): number {
  let high = first, low = 0, left = scale, added = false;
  // 10^scale, then `second`, then 10^power, all in one loop: each turn is one factor.
  while (true) {
    const divide = left < 0;
    const step = divide ? (left < -22 ? 22 : -left) : left > 22 ? 22 : left;
    const factor = tenTo(step);
    const from = divide ? high / factor : high;
    // from * factor, exact: product + rest (Dekker).
    const product = from * factor;
    const fromSplit = from * 134217729, factorSplit = factor * 134217729;
    const fromTop = fromSplit - (fromSplit - from), factorTop = factorSplit - (factorSplit - factor);
    const fromRest = from - fromTop, factorRest = factor - factorTop;
    const rest = ((fromTop * factorTop - product) + fromTop * factorRest + fromRest * factorTop) + fromRest * factorRest;
    const under = divide ? ((high - product) - rest + low) / factor : rest + low * factor;
    const over = divide ? from : product;
    high = over + under;
    low = under - (high - over);
    left = divide ? left + step : left - step;
    if (left !== 0) continue;
    if (added) break;
    const sum = high + (low + second);
    low = ((low + second) - (sum - high)) * away;
    high = sum * away;
    added = true;
    left = power;
    if (left === 0) break;
  }
  near = high / away;
  const error = high * __NTSC_READ_ERROR;
  // From the smallest normal double down, the last place is not where this rounds.
  return near > 2.2250738585072014e-308 && high + (low + error) === high && high + (low - error) === high ? near : -1;
}

/** The sign of digits * 10^power - (half * 2 + 1) * 2^exponent. */
function __ntsc_read_order(digits: number[], power: number, half: number, exponent: number): number {
  const written: number[] = [];
  for (let index = 0; index < digits.length; index++) __ntsc_array_push_native(written, digits[index]!);
  const middle = __ntsc_fmt_big(half);
  if (half === 0) __ntsc_array_push_native(middle, 0);
  __ntsc_fmt_mul_small(middle, 2);
  __ntsc_array_set_native(middle, 0, middle[0]! + 1);
  __ntsc_fmt_mul_pow10(power < 0 ? middle : written, power < 0 ? -power : power);
  __ntsc_fmt_mul_pow2(exponent < 0 ? written : middle, exponent < 0 ? -exponent : exponent);
  return __ntsc_fmt_compare(written, middle);
}

/** Step 3. The value is digits * 10^power, and `near` is close to it: the nearest one is reached a double at a time. */
function __ntsc_read_exact(digits: number[], power: number): number {
  // near = whole * 2^exponent.
  let whole = near, exponent = 0;
  if (near === Infinity) {
    whole = __NTSC_READ_TWO_53 - 1;
    exponent = 971;
  }
  while (whole >= __NTSC_READ_TWO_53) {
    whole = whole / 2;
    exponent += 1;
  }
  while (whole < __NTSC_READ_TWO_52 && exponent > -1074) {
    whole = whole * 2;
    exponent -= 1;
  }
  while (true) {
    const above = __ntsc_read_order(digits, power, whole, exponent - 1);
    if (above > 0 || (above === 0 && whole % 2 === 1)) {
      whole += 1;
      if (whole === __NTSC_READ_TWO_53) {
        whole = __NTSC_READ_TWO_52;
        exponent += 1;
        if (exponent > 971) return Infinity;
      }
      continue;
    }
    if (whole === 0) return 0;
    // Under a power of two the doubles are twice as close.
    const closer = whole === __NTSC_READ_TWO_52 && exponent > -1074;
    const below = closer ? __ntsc_read_order(digits, power, whole * 2 - 1, exponent - 2) : __ntsc_read_order(digits, power, whole - 1, exponent - 1);
    if (below > 0 || (below === 0 && whole % 2 === 0)) break;
    if (closer) {
      whole = __NTSC_READ_TWO_53 - 1;
      exponent -= 1;
    } else {
      whole -= 1;
    }
  }
  while (exponent > 0) {
    whole = whole * 2;
    exponent -= 1;
  }
  // `whole` is an integer: only the last halving can reach the smallest doubles, and it is exact there too.
  while (exponent < 0) {
    whole = whole / 2;
    exponent += 1;
  }
  return whole;
}

// How many digits the integer of __ntsc_read_digits has (a module-level out value).
let __ntsc_read_used = 0;

/** The digits of the literal as one integer, all of them up to __NTSC_READ_DIGITS and then a 1 if any other is not zero. */
function __ntsc_read_digits(text: string, start: number, end: number): number[] {
  const out: number[] = [];
  let group = 0, scale = 1, seen = 0, more = false;
  for (let cursor = start; cursor < end; cursor++) {
    const byte = __ntsc_string_byte_at_native(text, cursor);
    if (byte === 46) continue;
    if (byte < 48 || byte > 57) break;
    if (seen === __NTSC_READ_DIGITS) {
      if (byte !== 48) more = true;
      continue;
    }
    if (byte === 48 && seen === 0) continue;
    seen += 1;
    group = group * 10 + (byte - 48);
    scale = scale * 10;
    if (scale === 10000000) {
      __ntsc_read_append(out, scale, group);
      group = 0;
      scale = 1;
    }
  }
  __ntsc_read_append(out, scale, group);
  if (more) __ntsc_read_append(out, 10, 1);
  __ntsc_read_used = more ? seen + 1 : seen;
  return out;
}

/** limbs * scale + added. */
function __ntsc_read_append(limbs: number[], scale: number, added: number): void {
  __ntsc_fmt_mul_small(limbs, scale);
  let carry = added;
  for (let index = 0; carry > 0; index++) {
    if (index === limbs.length) __ntsc_array_push_native(limbs, 0);
    const sum = limbs[index]! + carry;
    carry = sum >= __NTSC_FMT_BASE ? 1 : 0;
    __ntsc_array_set_native(limbs, index, sum - carry * __NTSC_FMT_BASE);
  }
}

/** Step 2 for text[start, end), a decimal literal without sign: digits with at most one point, and an exponent or none. -1 when it cannot answer. */
function readTwice(text: string, start: number, end: number): number {
  // The first 15 digits that count and the next 15; the value is digits * 10^power.
  let first = 0, second = 0, secondScale = 0, digits = 0, power = 0, point = false, cursor = start;
  while (cursor < end) {
    const byte = text.byteAt(cursor);
    if (byte === 46) {
      point = true;
    } else {
      if (byte < 48 || byte > 57) break;
      if (digits < 30) {
        if (digits < 15) {
          first = first * 10 + (byte - 48);
        } else {
          second = second * 10 + (byte - 48);
          secondScale += 1;
        }
        if (first > 0) digits += 1;
        if (point) power -= 1;
      } else {
        digits += 1;
        if (!point) power += 1;
      }
    }
    cursor += 1;
  }
  if (first === 0) return 0;
  let written = 0;
  if (cursor < end) {
    cursor += 1;
    const sign = text.byteAt(cursor);
    if (sign === 43 || sign === 45) cursor += 1;
    while (cursor < end) {
      if (written < __NTSC_READ_ROOM) written = written * 10 + (text.byteAt(cursor) - 48);
      cursor += 1;
    }
    if (sign === 45) written = -written;
  }
  power += written;
  const kept = digits < 30 ? digits : 30;
  // The value is below 10^(kept + power), and not below a tenth of it.
  if (kept + power > 310) return 1e999;
  if (kept + power < -324) return 0;

  const away = kept + power > 200 ? __NTSC_READ_TWO_MINUS_200 : kept + power < -200 ? __NTSC_READ_TWO_200 : 1;
  lastPower = power + kept;
  return roundOnce(first, second, secondScale, power, away);
}

/** Steps 2 and 3. */
function __ntsc_read_nearest(text: string, start: number, end: number): number {
  const value = readTwice(text, start, end);
  if (value >= 0) return value;
  const digits = __ntsc_read_digits(text, start, end);
  return __ntsc_read_exact(digits, lastPower - __ntsc_read_used);
}

/**
 * The value of text[start, end), a decimal literal without sign that the caller has walked: `mantissa` * 10^`exponent`, where `whole` says that every
 * digit is in the mantissa.
 */
export function __ntsc_read_decimal(text: string, start: number, end: number, mantissa: number, exponent: number, whole: boolean): number {
  if (whole && exponent >= -22 && exponent <= 22) {
    return exponent < 0 ? mantissa / __NTSC_READ_POWERS_OF_TEN[-exponent]! : mantissa * __NTSC_READ_POWERS_OF_TEN[exponent]!;
  }
  return __ntsc_read_nearest(text, start, end);
}

function __ntsc_read_digit(byte: number): number {
  if (byte >= 48 && byte <= 57) return byte - 48;
  if (byte >= 97 && byte <= 122) return byte - 87;
  if (byte >= 65 && byte <= 90) return byte - 55;
  return 99;
}

// End of the last run of digits read by __ntsc_read_integer (a module-level out value).
export let __ntsc_read_end = 0;

/** The integer at the start of text[start, end) in `radix`, up to the first byte that is not one of its digits; NaN without any. */
export function __ntsc_read_integer(text: string, start: number, end: number, radix: number): number {
  let value = 0, cursor = start;
  while (cursor < end) {
    const digit = __ntsc_read_digit(__ntsc_string_byte_at_native(text, cursor));
    if (digit >= radix) break;
    value = value * radix + digit;
    cursor += 1;
  }
  __ntsc_read_end = cursor;
  if (cursor === start) return NaN;
  if (value < __NTSC_READ_TWO_53) return value;
  if (radix === 10) return __ntsc_read_nearest(text, start, cursor);
  // Rounded at each digit: once again in exact integers, rounded once.
  const limbs: number[] = [];
  for (let index = start; index < cursor; index++) {
    __ntsc_read_append(limbs, radix, __ntsc_read_digit(__ntsc_string_byte_at_native(text, index)));
    if (limbs.length > 43) return Infinity;
  }
  let extra = 0;
  while (limbs.length < 4) {
    __ntsc_fmt_mul_small(limbs, __NTSC_FMT_BASE);
    extra += 1;
  }
  // The top four limbs hold 73 bits or more, and half a unit stands for what is under them: the sum is the one operation that rounds.
  const under = limbs.length - 4;
  let rest = 0;
  for (let index = 0; index < under; index++) if (limbs[index]! > 0) rest = 0.5;
  const top = (limbs[under + 3]! * __NTSC_FMT_BASE + limbs[under + 2]!) * __NTSC_FMT_BASE * __NTSC_FMT_BASE;
  let out = top + (limbs[under + 1]! * __NTSC_FMT_BASE + limbs[under]! + rest);
  for (let index = 0; index < extra; index++) out = out / __NTSC_FMT_BASE;
  for (let index = 0; index < under; index++) out = out * __NTSC_FMT_BASE;
  return out;
}
