/**
 * Number.prototype.toString(radix), toFixed, toPrecision and toExponential with
 * ECMAScript semantics. The decimal methods round the EXACT value of the double
 * (m * 2^e is m * 5^k / 10^k, a finite decimal) half up, as the specification
 * picks the larger n on a tie; toString(radix) follows V8's DoubleToRadixCString
 * (integer digits, then fraction digits until the gap to the next double).
 * Woven when a source calls one of them on a number; strings are built from
 * character codes (no number-to-string coercion in here).
 */
import { __ntsc_array_push_native, __ntsc_string_from_code_unit_native } from "native:ts";
import {
  __ntsc_fmt_digit_text,
  __ntsc_fmt_integer_text,
  __ntsc_fmt_last_point,
  __ntsc_fmt_shortest,
  __ntsc_fmt_zeros,
  __ntsc_nf_fixed,
  __ntsc_number_format,
} from "./number-format.ts";
import { __ntsc_fmt_big, __ntsc_fmt_mul_pow2, __ntsc_fmt_mul_small, __ntsc_fmt_trim } from "./limbs.ts";

const __NTSC_NUM_DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";

function __ntsc_num_range_error(message: string): RangeError {
  return new RangeError(message);
}

/** a / d for a small d, in place; returns the remainder. */
function __ntsc_num_div_small(a: number[], d: number): number {
  let remainder = 0;
  let index = a.length - 1;
  while (index >= 0) {
    const current = remainder * 16777216 + a[index]!;
    const quotient = Math.floor(current / d);
    a[index] = quotient;
    remainder = current - quotient * d;
    index -= 1;
  }
  __ntsc_fmt_trim(a);
  return remainder;
}

/** Decimal digits of a big integer (most significant first). */
function __ntsc_num_big_digits(value: number[]): number[] {
  const out: number[] = [];
  const work: number[] = [];
  let index = 0;
  while (index < value.length) {
    __ntsc_array_push_native(work, value[index]!);
    index += 1;
  }
  __ntsc_fmt_trim(work);
  if (work.length === 0) return [0];
  const reversed: number[] = [];
  while (work.length > 0) {
    let chunk = __ntsc_num_div_small(work, 10000000);
    let count = 0;
    while (count < 7 && (work.length > 0 || chunk > 0)) {
      __ntsc_array_push_native(reversed, chunk % 10);
      chunk = Math.floor(chunk / 10);
      count += 1;
    }
  }
  let at = reversed.length - 1;
  while (at > 0 && reversed[at] === 0) at -= 1;
  while (at >= 0) {
    __ntsc_array_push_native(out, reversed[at]!);
    at -= 1;
  }
  return out;
}

// Out value of __ntsc_num_exact: the decimal point position (value = 0.d1d2... * 10^point).
let __ntsc_num_point = 0;

/** The exact decimal digits of a finite double v > 0 (no trailing zeros dropped). */
function __ntsc_num_exact(v: number): number[] {
  let m = v;
  let e = 0;
  while (m >= 9007199254740992) {
    m = m / 2;
    e += 1;
  }
  while (Math.floor(m) !== m && e > -1074) {
    m = m * 2;
    e -= 1;
  }
  const big = __ntsc_fmt_big(m);
  let fraction = 0;
  if (e >= 0) {
    __ntsc_fmt_mul_pow2(big, e);
  } else {
    // m / 2^k = m * 5^k / 10^k.
    let k = -e;
    while (k >= 10) {
      __ntsc_fmt_mul_small(big, 9765625);
      k -= 10;
    }
    let factor = 1;
    while (k > 0) {
      factor = factor * 5;
      k -= 1;
    }
    if (factor > 1) __ntsc_fmt_mul_small(big, factor);
    fraction = -e;
  }
  const digits = __ntsc_num_big_digits(big);
  __ntsc_num_point = digits.length - fraction;
  return digits;
}

/**
 * Rounds exact digits (with point) half up to keep the digits before index
 * `cut`; returns the kept digits and leaves the (possibly moved) point in
 * __ntsc_num_point.
 */
function __ntsc_num_round(digits: number[], point: number, cut: number): number[] {
  const kept: number[] = [];
  let index = 0;
  while (index < cut) {
    __ntsc_array_push_native(kept, index < digits.length ? digits[index]! : 0);
    index += 1;
  }
  let roundUp = cut >= 0 && cut < digits.length && digits[cut]! >= 5;
  if (cut < 0) roundUp = false;
  __ntsc_num_point = point;
  if (roundUp) {
    let at = kept.length - 1;
    while (at >= 0) {
      if (kept[at]! < 9) {
        kept[at] = kept[at]! + 1;
        break;
      }
      kept[at] = 0;
      at -= 1;
    }
    if (at < 0) {
      // 9.99 -> 10.0: a new leading digit.
      const grown: number[] = [1];
      let copy = 0;
      while (copy < kept.length) {
        __ntsc_array_push_native(grown, kept[copy]!);
        copy += 1;
      }
      __ntsc_num_point = point + 1;
      return grown;
    }
  }
  return kept;
}

function __ntsc_num_integer_argument(value: unknown): number {
  if (value === undefined) return 0;
  const number = typeof value === "number" ? value : Number(value);
  if (number !== number) return 0;
  return number < 0 ? -Math.floor(-number) : Math.floor(number);
}

export function __ntsc_number_to_fixed(x: number, digitsArg?: unknown): string {
  const f = __ntsc_num_integer_argument(digitsArg);
  if (f < 0 || f > 100) throw __ntsc_num_range_error("toFixed() digits argument must be between 0 and 100");
  if (x !== x) return "NaN";
  const negative = x < 0;
  const magnitude = negative ? -x : x;
  if (magnitude >= 1e21) return __ntsc_number_format(x, "0");
  const short = __ntsc_nf_fixed(magnitude, f, negative ? 1 : 0);
  if (short !== "") return short;
  let digits: number[] = [0];
  let point = 1;
  if (magnitude > 0) {
    const exact = __ntsc_num_exact(magnitude);
    digits = __ntsc_num_round(exact, __ntsc_num_point, __ntsc_num_point + f);
    point = __ntsc_num_point;
  }
  // Integer part: the digits before the point (or 0); then f fraction digits.
  let integerText = "";
  let fractionText = "";
  if (point <= 0) {
    integerText = "0";
    fractionText = __ntsc_fmt_zeros(-point < f ? -point : f) + __ntsc_fmt_digit_text(digits, 0, digits.length);
  } else {
    integerText = __ntsc_fmt_digit_text(digits, 0, point < digits.length ? point : digits.length) +
      (point > digits.length ? __ntsc_fmt_zeros(point - digits.length) : "");
    fractionText = point < digits.length ? __ntsc_fmt_digit_text(digits, point, digits.length) : "";
  }
  if (integerText.length === 0) integerText = "0";
  while (fractionText.length < f) fractionText = fractionText + "0";
  if (fractionText.length > f) fractionText = fractionText.slice(0, f);
  const text = f > 0 ? integerText + "." + fractionText : integerText;
  return negative ? "-" + text : text;
}

function __ntsc_num_exponent_text(exponent: number): string {
  return "e" + (exponent < 0 ? "-" : "+") + __ntsc_fmt_integer_text(exponent < 0 ? -exponent : exponent);
}

export function __ntsc_number_to_exponential(x: number, digitsArg?: unknown): string {
  const f = __ntsc_num_integer_argument(digitsArg);
  if (x !== x) return "NaN";
  if (x === Infinity) return "Infinity";
  if (x === -Infinity) return "-Infinity";
  if (f < 0 || f > 100) throw __ntsc_num_range_error("toExponential() argument must be between 0 and 100");
  const negative = x < 0;
  const magnitude = negative ? -x : x;
  let digits: number[] = [];
  let point = 1;
  if (magnitude === 0) {
    digits = [0];
    let count = 0;
    while (count < f) {
      __ntsc_array_push_native(digits, 0);
      count += 1;
    }
  } else if (digitsArg === undefined) {
    digits = __ntsc_fmt_shortest(magnitude);
    point = __ntsc_fmt_last_point();
  } else {
    const exact = __ntsc_num_exact(magnitude);
    digits = __ntsc_num_round(exact, __ntsc_num_point, f + 1);
    point = __ntsc_num_point;
    // 9.995 -> 10.00: the carry added a digit; keep f + 1 of them.
    if (digits.length > f + 1) digits.length = f + 1;
  }
  let text = __ntsc_fmt_digit_text(digits, 0, 1);
  if (digits.length > 1) text = text + "." + __ntsc_fmt_digit_text(digits, 1, digits.length);
  text = text + __ntsc_num_exponent_text(magnitude === 0 ? 0 : point - 1);
  return negative ? "-" + text : text;
}

export function __ntsc_number_to_precision(x: number, precisionArg?: unknown): string {
  if (precisionArg === undefined) return __ntsc_number_format(x, "0");
  const p = __ntsc_num_integer_argument(precisionArg);
  if (x !== x) return "NaN";
  if (x === Infinity) return "Infinity";
  if (x === -Infinity) return "-Infinity";
  if (p < 1 || p > 100) throw __ntsc_num_range_error("toPrecision() argument must be between 1 and 100");
  const negative = x < 0;
  const magnitude = negative ? -x : x;
  let digits: number[] = [];
  let e = 0;
  if (magnitude === 0) {
    let count = 0;
    while (count < p) {
      __ntsc_array_push_native(digits, 0);
      count += 1;
    }
  } else {
    const exact = __ntsc_num_exact(magnitude);
    digits = __ntsc_num_round(exact, __ntsc_num_point, p);
    if (digits.length > p) digits.length = p;
    e = __ntsc_num_point - 1;
  }
  let text = "";
  if (e < -6 || e >= p) {
    text = __ntsc_fmt_digit_text(digits, 0, 1);
    if (p > 1) text = text + "." + __ntsc_fmt_digit_text(digits, 1, p);
    text = text + __ntsc_num_exponent_text(e);
  } else if (e >= 0) {
    text = __ntsc_fmt_digit_text(digits, 0, e + 1);
    if (p > e + 1) text = text + "." + __ntsc_fmt_digit_text(digits, e + 1, p);
  } else {
    text = "0." + __ntsc_fmt_zeros(-e - 1) + __ntsc_fmt_digit_text(digits, 0, p);
  }
  return negative ? "-" + text : text;
}

/** The gap from v (> 0) to the next double, halved: V8's delta. */
function __ntsc_num_half_ulp(v: number): number {
  let scale = 1;
  let magnitude = v;
  let exponent = 0;
  while (magnitude >= 2) {
    magnitude = magnitude / 2;
    exponent += 1;
  }
  while (magnitude < 1 && exponent > -1022) {
    magnitude = magnitude * 2;
    exponent -= 1;
  }
  let ulpExponent = exponent - 52;
  if (ulpExponent < -1074) ulpExponent = -1074;
  let index = 0;
  if (ulpExponent >= 0) {
    while (index < ulpExponent) {
      scale = scale * 2;
      index += 1;
    }
  } else {
    while (index < -ulpExponent) {
      scale = scale / 2;
      index += 1;
    }
  }
  const half = 0.5 * scale;
  return half > 0 ? half : 5e-324;
}

export function __ntsc_number_to_string_radix(x: number, radixArg?: unknown): string {
  const radix = radixArg === undefined ? 10 : __ntsc_num_integer_argument(radixArg);
  if (radix < 2 || radix > 36) throw __ntsc_num_range_error("toString() radix must be between 2 and 36");
  if (radix === 10 || x !== x || x === Infinity || x === -Infinity) return __ntsc_number_format(x, "0");
  if (x === 0) return "0";
  const negative = x < 0;
  const value = negative ? -x : x;
  let integer = Math.floor(value);
  let fraction = value - integer;
  let delta = __ntsc_num_half_ulp(value);
  // Fraction digits (V8's DoubleToRadixCString).
  const fractionCodes: number[] = [];
  if (fraction >= delta) {
    for (;;) {
      fraction = fraction * radix;
      delta = delta * radix;
      const digit = Math.floor(fraction);
      __ntsc_array_push_native(fractionCodes, digit);
      fraction = fraction - digit;
      if (fraction > 0.5 || (fraction === 0.5 && digit % 2 === 1)) {
        if (fraction + delta > 1) {
          // Round up, propagating the carry (possibly into the integer).
          let at = fractionCodes.length - 1;
          for (;;) {
            if (at < 0) {
              integer = integer + 1;
              break;
            }
            const current = fractionCodes[at]!;
            if (current + 1 < radix) {
              fractionCodes[at] = current + 1;
              fractionCodes.length = at + 1;
              break;
            }
            at -= 1;
            fractionCodes.length = at + 1;
          }
          break;
        }
      }
      if (!(fraction >= delta)) break;
    }
  }
  // Integer digits; beyond 2^53 the low digits are not represented and are zeros.
  const integerCodes: number[] = [];
  let zeros = 0;
  while (integer / radix >= 9007199254740992) {
    integer = integer / radix;
    zeros += 1;
  }
  integer = Math.floor(integer);
  do {
    const remainder = integer % radix;
    __ntsc_array_push_native(integerCodes, remainder);
    integer = (integer - remainder) / radix;
  } while (integer > 0);
  let text = negative ? "-" : "";
  let at = integerCodes.length - 1;
  while (at >= 0) {
    text = text + __ntsc_string_from_code_unit_native(__NTSC_NUM_DIGITS.charCodeAt(integerCodes[at]!));
    at -= 1;
  }
  let count = 0;
  while (count < zeros) {
    text = text + "0";
    count += 1;
  }
  if (fractionCodes.length > 0) {
    text = text + ".";
    let index = 0;
    while (index < fractionCodes.length) {
      text = text + __ntsc_string_from_code_unit_native(__NTSC_NUM_DIGITS.charCodeAt(fractionCodes[index]!));
      index += 1;
    }
  }
  return text;
}
