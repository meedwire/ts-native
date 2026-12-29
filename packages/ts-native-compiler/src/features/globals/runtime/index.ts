/**
 * native:globals runtime — the global conversion and number functions with
 * ECMAScript semantics, woven only into programs that call them: `Number()`,
 * `parseInt`, `parseFloat`, `isNaN`, `isFinite`, the `Number.*` statics and
 * `Math.abs/round/trunc/sign`. (`String()`/`Boolean()` lower to `"" + x` and
 * `!!x`; `Math.floor/ceil/max/min` are emitter intrinsics.)
 *
 * Strings are UTF-8 bytes; every grammar here is ASCII, so bytes are enough.
 * Every number read is the double nearest to the text (number-read.ts).
 */
import {
  __ntsc_array_push_native,
  __ntsc_json_object_keys_api,
  __ntsc_json_plain_get_property_api,
  __ntsc_json_plain_set_property_api,
  __ntsc_string_byte_at_native,
  __ntsc_string_byte_length_native,
  __ntsc_string_data_address_native,
  __ntsc_string_from_bytes_native,
  __ntsc_string_from_code_unit_native,
  __ntsc_string_seal_native,
  __ntsc_string_slice_native,
  __ntsc_mem_heap_block_native,
  __ntsc_mem_value_address_native,
} from "native:ts";
import { foreign } from "native:ffi";
import type { usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_string_utf8_sequence } from "native:string";
import { __NTSC_READ_ROOM, __ntsc_read_decimal, __ntsc_read_end, __ntsc_read_integer } from "./number-read.ts";

// End of the last decimal read by __ntsc_parse_decimal (a module-level out value).
let __ntsc_decimal_end = 0;

function byteAt(text: string, index: number): number {
  return __ntsc_string_byte_at_native(text, index);
}

/** Bytes of white space or line terminator at `index` (0 when there is none). */
function whitespaceAt(text: string, index: number, end: number): number {
  const byte = byteAt(text, index);
  if (byte === 32 || (byte >= 9 && byte <= 13)) return 1;
  // U+00A0, U+FEFF, U+2028/U+2029 in UTF-8.
  if (byte === 0xc2 && index + 1 < end && byteAt(text, index + 1) === 0xa0) return 2;
  if (byte === 0xef && index + 2 < end && byteAt(text, index + 1) === 0xbb && byteAt(text, index + 2) === 0xbf) return 3;
  if (byte === 0xe2 && index + 2 < end && byteAt(text, index + 1) === 0x80) {
    const last = byteAt(text, index + 2);
    if (last === 0xa8 || last === 0xa9) return 3;
  }
  return 0;
}

function skipWhitespace(text: string, index: number, end: number): number {
  let cursor = index;
  while (cursor < end) {
    const width = whitespaceAt(text, cursor, end);
    if (width === 0) break;
    cursor += width;
  }
  return cursor;
}

/** End of the text without its trailing white space. */
function trimEnd(text: string, start: number, end: number): number {
  let cursor = end;
  while (cursor > start) {
    const byte = byteAt(text, cursor - 1);
    if (byte === 32 || (byte >= 9 && byte <= 13)) {
      cursor--;
      continue;
    }
    if (byte === 0xa0 && cursor - 2 >= start && byteAt(text, cursor - 2) === 0xc2) {
      cursor -= 2;
      continue;
    }
    if (cursor - 3 >= start) {
      const first = byteAt(text, cursor - 3);
      const second = byteAt(text, cursor - 2);
      if ((first === 0xef && second === 0xbb && byte === 0xbf) || (first === 0xe2 && second === 0x80 && (byte === 0xa8 || byte === 0xa9))) {
        cursor -= 3;
        continue;
      }
    }
    break;
  }
  return cursor;
}

/** `[+-]? (Infinity | digits [. digits] | . digits) ([eE] [+-]? digits)?`; NaN without digits. */
function __ntsc_parse_decimal(text: string, start: number, end: number): number {
  let cursor = start;
  let sign = 1;
  if (cursor < end) {
    const first = byteAt(text, cursor);
    if (first === 43 || first === 45) {
      if (first === 45) sign = -1;
      cursor++;
    }
  }
  const infinity = "Infinity";
  if (end - cursor >= 8) {
    let matches = true;
    for (let index = 0; index < 8; index++) {
      if (byteAt(text, cursor + index) !== byteAt(infinity, index)) {
        matches = false;
        break;
      }
    }
    if (matches) {
      __ntsc_decimal_end = cursor + 8;
      return sign * Infinity;
    }
  }
  let mantissa = 0;
  let exponent = 0;
  let whole = true;
  let sawDigit = false;
  const digitsAt = cursor;
  while (cursor < end) {
    const digit = byteAt(text, cursor) - 48;
    if (digit < 0 || digit > 9) break;
    if (mantissa < __NTSC_READ_ROOM) mantissa = mantissa * 10 + digit;
    else whole = false;
    sawDigit = true;
    cursor++;
  }
  if (cursor < end && byteAt(text, cursor) === 46) {
    cursor++;
    while (cursor < end) {
      const digit = byteAt(text, cursor) - 48;
      if (digit < 0 || digit > 9) break;
      if (mantissa < __NTSC_READ_ROOM) {
        mantissa = mantissa * 10 + digit;
        exponent--;
      } else {
        whole = false;
      }
      sawDigit = true;
      cursor++;
    }
  }
  if (!sawDigit) {
    __ntsc_decimal_end = start;
    return NaN;
  }
  if (cursor < end && (byteAt(text, cursor) === 101 || byteAt(text, cursor) === 69)) {
    let exponentCursor = cursor + 1;
    let exponentSign = 1;
    if (exponentCursor < end && (byteAt(text, exponentCursor) === 43 || byteAt(text, exponentCursor) === 45)) {
      if (byteAt(text, exponentCursor) === 45) exponentSign = -1;
      exponentCursor++;
    }
    let exponentValue = 0;
    let exponentDigits = 0;
    while (exponentCursor < end) {
      const digit = byteAt(text, exponentCursor) - 48;
      if (digit < 0 || digit > 9) break;
      if (exponentValue < __NTSC_READ_ROOM) exponentValue = exponentValue * 10 + digit;
      exponentDigits++;
      exponentCursor++;
    }
    if (exponentDigits > 0) {
      exponent += exponentSign * exponentValue;
      cursor = exponentCursor;
    }
  }
  __ntsc_decimal_end = cursor;
  return sign * (whole && exponent === 0 ? mantissa : __ntsc_read_decimal(text, digitsAt, cursor, mantissa, exponent, whole));
}

/** Digits of `radix` over the whole range; NaN when empty or not all digits. */
function parseRadixWhole(text: string, start: number, end: number, radix: number): number {
  const value = __ntsc_read_integer(text, start, end, radix);
  return __ntsc_read_end === end ? value : NaN;
}

/** StringToNumber: the whole trimmed text must be one numeric literal. */
function stringToNumber(text: string): number {
  const length = __ntsc_string_byte_length_native(text);
  const start = skipWhitespace(text, 0, length);
  const end = trimEnd(text, start, length);
  if (start >= end) return 0;
  if (end - start > 2 && byteAt(text, start) === 48) {
    const prefix = byteAt(text, start + 1) | 32;
    if (prefix === 120) return parseRadixWhole(text, start + 2, end, 16);
    if (prefix === 111) return parseRadixWhole(text, start + 2, end, 8);
    if (prefix === 98) return parseRadixWhole(text, start + 2, end, 2);
  }
  const value = __ntsc_parse_decimal(text, start, end);
  return __ntsc_decimal_end === end ? value : NaN;
}

export function __ntsc_to_number(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value === null) return 0;
  if (value === undefined) return NaN;
  if (typeof value === "string") return stringToNumber(value);
  // An array's ToPrimitive is its join: `+["9"]` is 9, `+[]` is 0. The join is
  // explicit: `"" + value` of an object needs value-text.ts, which a runtime
  // does not weave on its own.
  if (Array.isArray(value)) return stringToNumber((value as unknown[]).join(","));
  return NaN;
}

export function __ntsc_parse_int(value: unknown, radixValue?: unknown): number {
  const text = typeof value === "string" ? value : "" + value;
  const length = __ntsc_string_byte_length_native(text);
  let cursor = skipWhitespace(text, 0, length);
  let sign = 1;
  if (cursor < length) {
    const first = byteAt(text, cursor);
    if (first === 43 || first === 45) {
      if (first === 45) sign = -1;
      cursor++;
    }
  }
  let radix = radixValue === undefined ? 0 : __ntsc_to_number(radixValue);
  radix = radix !== radix || radix === Infinity || radix === -Infinity ? 0 : (radix < 0 ? -Math.floor(-radix) : Math.floor(radix));
  let stripPrefix = true;
  if (radix !== 0) {
    if (radix < 2 || radix > 36) return NaN;
    if (radix !== 16) stripPrefix = false;
  } else {
    radix = 10;
  }
  if (stripPrefix && length - cursor >= 2 && byteAt(text, cursor) === 48 && (byteAt(text, cursor + 1) | 32) === 120) {
    cursor += 2;
    radix = 16;
  }
  return sign * __ntsc_read_integer(text, cursor, length, radix);
}

export function __ntsc_parse_float(value: unknown): number {
  const text = typeof value === "string" ? value : "" + value;
  const length = __ntsc_string_byte_length_native(text);
  const start = skipWhitespace(text, 0, length);
  return __ntsc_parse_decimal(text, start, length);
}

export function __ntsc_is_nan(value: unknown): boolean {
  const number = __ntsc_to_number(value);
  return number !== number;
}

export function __ntsc_is_finite(value: unknown): boolean {
  const number = __ntsc_to_number(value);
  return number === number && number !== Infinity && number !== -Infinity;
}

export function __ntsc_number_is_nan(value: unknown): boolean {
  return typeof value === "number" && value !== value;
}

export function __ntsc_number_is_finite(value: unknown): boolean {
  return typeof value === "number" && value === value && value !== Infinity && value !== -Infinity;
}

export function __ntsc_number_is_integer(value: unknown): boolean {
  return typeof value === "number" && __ntsc_number_is_finite(value) && Math.floor(value) === value;
}

export function __ntsc_number_is_safe_integer(value: unknown): boolean {
  return typeof value === "number" && __ntsc_number_is_integer(value) && value <= 9007199254740991 && value >= -9007199254740991;
}

// `__ntsc_math_*_f64(x)`: a funcao em software, para x JA numero. Onde o alvo tem lane de double em
// registrador (arm64, x86_64: llvm/emitter/number-lane.ts) o emitter troca a CHAMADA pela instrucao de
// maquina (fabs/fsqrt/frintz, `round` do JS) e nenhum destes corpos executa; o armv7 (softfp) os executa.
function __ntsc_math_abs_f64(number: number): number {
  if (number === 0) return 0;
  return number < 0 ? -number : number;
}

function __ntsc_math_trunc_f64(number: number): number {
  return number < 0 ? -Math.floor(-number) : Math.floor(number);
}

export function __ntsc_math_abs(value: unknown): number {
  return __ntsc_math_abs_f64(__ntsc_to_number(value));
}

export function __ntsc_math_trunc(value: unknown): number {
  return __ntsc_math_trunc_f64(__ntsc_to_number(value));
}

export function __ntsc_math_sign(value: unknown): number {
  const number = __ntsc_to_number(value);
  if (number > 0) return 1;
  if (number < 0) return -1;
  return number;
}

/** Rounds half up (towards +Infinity), keeping -0 for -0.5 <= x < 0. */
function __ntsc_math_round_f64(number: number): number {
  if (number !== number || number === Infinity || number === -Infinity) return number;
  const floor = Math.floor(number);
  const rounded = number - floor >= 0.5 ? floor + 1 : floor;
  if (rounded === 0 && number < 0) return -0;
  return rounded;
}

export function __ntsc_math_round(value: unknown): number {
  return __ntsc_math_round_f64(__ntsc_to_number(value));
}

// --- Math.sqrt/log/exp/pow/log2/log10 and the `**` operator ------------------------
//
// Double arithmetic only (no libm): powers of two by squaring are exact, frexp
// scales by powers of two, sqrt rounds to the nearest double with an exact
// Dekker residual, log/exp are fdlibm's algorithms. pow follows ECMAScript's
// Number::exponentiate: integer exponents by squaring, x ** 0.5 = sqrt(x), other
// exponents exp(y * log(x)) (the last digit may differ from V8's fdlibm pow).

const __NTSC_MATH_LN2_HI = 6.93147180369123816490e-01;
const __NTSC_MATH_LN2_LO = 1.90821492927058770002e-10;
const __NTSC_MATH_INV_LN2 = 1.44269504088896338700e+00;
const __NTSC_MATH_SQRT2 = 1.4142135623730951;
const __NTSC_MATH_TWO_64 = 18446744073709551616;
const __NTSC_MATH_TWO_M64 = 5.421010862427522e-20;

// frexp out value: the binary exponent of the last __ntsc_math_frexp argument.
export let __ntsc_math_frexp_exponent = 0;

/** base ** n for an integer n >= 0, by squaring. */
function __ntsc_math_ipow(base: number, n: number): number {
  let result = 1;
  let factor = base;
  let rest = n;
  while (rest > 0) {
    if (rest % 2 === 1) result = result * factor;
    rest = Math.floor(rest / 2);
    if (rest > 0) factor = factor * factor;
  }
  return result;
}

/** 2 ** k, exact for an integer k in the double range. */
export function __ntsc_math_pow2(k: number): number {
  return k >= 0 ? __ntsc_math_ipow(2, k) : __ntsc_math_ipow(0.5, -k);
}

/** m in [1, 2) with x = m * 2 ** __ntsc_math_frexp_exponent, for a finite x > 0. */
export function __ntsc_math_frexp(x: number): number {
  let m = x;
  let k = 0;
  if (m >= 2) {
    while (m >= __NTSC_MATH_TWO_64) {
      m = m * __NTSC_MATH_TWO_M64;
      k += 64;
    }
    while (m >= 2) {
      m = m * 0.5;
      k += 1;
    }
  } else if (m < 1) {
    while (m < __NTSC_MATH_TWO_M64) {
      m = m * __NTSC_MATH_TWO_64;
      k -= 64;
    }
    while (m < 1) {
      m = m * 2;
      k -= 1;
    }
  }
  __ntsc_math_frexp_exponent = k;
  return m;
}

/** a*a - x exactly enough to compare (Dekker's product, no FMA). */
function __ntsc_math_square_residual(a: number, x: number): number {
  const split = 134217729 * a;
  const high = split - (split - a);
  const low = a - high;
  const product = a * a;
  const error = ((high * high - product) + 2 * high * low) + low * low;
  return (product - x) + error;
}

function __ntsc_math_sqrt_f64(x: number): number {
  if (x !== x || x < 0) return x === 0 ? x : NaN;
  if (x === 0 || x === Infinity) return x;
  const m = __ntsc_math_frexp(x);
  const k = __ntsc_math_frexp_exponent;
  // sqrt(m * 2^k) = sqrt(m * 2^(k mod 2)) * 2^(k div 2).
  const odd = ((k % 2) + 2) % 2;
  const scaledM = odd === 1 ? m * 2 : m;
  const half = (k - odd) / 2;
  let r = scaledM < 2 ? 1.2 : 1.7;
  let iteration = 0;
  while (iteration < 8) {
    r = 0.5 * (r + scaledM / r);
    iteration += 1;
  }
  // The nearest double: compare the neighbours by their exact square residual.
  const ulp = r >= 2 ? 4.440892098500626e-16 : 2.220446049250313e-16;
  let best = r;
  let bestResidual = __ntsc_math_square_residual(r, scaledM);
  const down = r - ulp;
  const up = r + ulp;
  const downResidual = __ntsc_math_square_residual(down, scaledM);
  const upResidual = __ntsc_math_square_residual(up, scaledM);
  if ((downResidual < 0 ? -downResidual : downResidual) < (bestResidual < 0 ? -bestResidual : bestResidual)) {
    best = down;
    bestResidual = downResidual;
  }
  if ((upResidual < 0 ? -upResidual : upResidual) < (bestResidual < 0 ? -bestResidual : bestResidual)) best = up;
  return best * __ntsc_math_pow2(half);
}

export function __ntsc_math_sqrt(value: unknown): number {
  return __ntsc_math_sqrt_f64(__ntsc_to_number(value));
}

export function __ntsc_math_log(value: unknown): number {
  const x = __ntsc_to_number(value);
  if (x !== x || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  let m = __ntsc_math_frexp(x);
  let k = __ntsc_math_frexp_exponent;
  if (m > __NTSC_MATH_SQRT2) {
    m = m * 0.5;
    k += 1;
  }
  const f = m - 1;
  if (f === 0) return k * __NTSC_MATH_LN2_HI + k * __NTSC_MATH_LN2_LO;
  const s = f / (2 + f);
  const z = s * s;
  const w = z * z;
  const t1 = w * (3.999999999940941908e-01 + w * (2.222219843214978396e-01 + w * 1.531383769920937332e-01));
  const t2 = z * (6.666666666666735130e-01 + w * (2.857142874366239149e-01 + w * (1.818357216161805012e-01 + w * 1.479819860511658591e-01)));
  const r = t2 + t1;
  const hfsq = 0.5 * f * f;
  if (k === 0) return f - (hfsq - s * (hfsq + r));
  return k * __NTSC_MATH_LN2_HI - ((hfsq - (s * (hfsq + r) + k * __NTSC_MATH_LN2_LO)) - f);
}

export function __ntsc_math_exp(value: unknown): number {
  const x = __ntsc_to_number(value);
  if (x !== x) return NaN;
  if (x > 709.782712893383973096) return Infinity;
  if (x < -745.13321910194110842) return 0;
  if (x === 0) return 1;
  const k = Math.floor(x * __NTSC_MATH_INV_LN2 + 0.5);
  const hi = x - k * __NTSC_MATH_LN2_HI;
  const lo = k * __NTSC_MATH_LN2_LO;
  const r = hi - lo;
  const t = r * r;
  const c = r - t * (1.66666666666666019037e-01 + t * (-2.77777777770155933842e-03 + t * (6.61375632143793436117e-05 +
    t * (-1.65339022054652515390e-06 + t * 4.13813679705723846039e-08))));
  const y = 1 - ((lo - (r * c) / (2 - c)) - hi);
  if (k > 1023) return y * 2 * __ntsc_math_pow2(k - 1);
  if (k < -1021) return y * __ntsc_math_pow2(k + 1000) * __ntsc_math_pow2(-1000);
  return y * __ntsc_math_pow2(k);
}

export function __ntsc_math_log2(value: unknown): number {
  const x = __ntsc_to_number(value);
  if (x !== x || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  const m = __ntsc_math_frexp(x);
  const k = __ntsc_math_frexp_exponent;
  if (m === 1) return k;
  return k + __ntsc_math_log(m) * 1.4426950408889634;
}

export function __ntsc_math_log10(value: unknown): number {
  const x = __ntsc_to_number(value);
  const result = __ntsc_math_log(x) * 0.4342944819032518;
  if (result !== result || result === Infinity || result === -Infinity) return result;
  // Exact powers of ten give exact results.
  const nearest = Math.floor(result + 0.5);
  if (nearest >= 0 && nearest <= 22 && __ntsc_math_ipow(10, nearest) === x) return nearest;
  if (nearest < 0 && nearest >= -22 && 1 / __ntsc_math_ipow(10, -nearest) === x) return nearest;
  return result;
}

function __ntsc_math_is_odd_integer(value: number): boolean {
  if (Math.floor(value) !== value) return false;
  const half = value / 2;
  return Math.floor(half) !== half;
}

/** Number::exponentiate (the `**` operator and Math.pow). */
export function __ntsc_math_pow(baseValue: unknown, exponentValue: unknown): number {
  const base = __ntsc_to_number(baseValue);
  const exponent = __ntsc_to_number(exponentValue);
  if (exponent !== exponent) return NaN;
  if (exponent === 0) return 1;
  if (base !== base) return NaN;
  if (exponent === Infinity || exponent === -Infinity) {
    const magnitude = base < 0 ? -base : base;
    if (magnitude === 1) return NaN;
    if (magnitude > 1) return exponent > 0 ? Infinity : 0;
    return exponent > 0 ? 0 : Infinity;
  }
  if (base === Infinity) return exponent > 0 ? Infinity : 0;
  if (base === -Infinity) {
    const odd = __ntsc_math_is_odd_integer(exponent);
    if (exponent > 0) return odd ? -Infinity : Infinity;
    return odd ? -0 : 0;
  }
  if (base === 0) {
    const negativeZero = 1 / base === -Infinity;
    const odd = __ntsc_math_is_odd_integer(exponent);
    if (exponent > 0) return negativeZero && odd ? -0 : 0;
    return negativeZero && odd ? -Infinity : Infinity;
  }
  if (Math.floor(exponent) === exponent && exponent <= 9007199254740992 && exponent >= -9007199254740992) {
    if (exponent > 0) return __ntsc_math_ipow(base, exponent);
    const power = __ntsc_math_ipow(base, -exponent);
    // 2 ** -1074: the power overflows while its reciprocal is still a double.
    if (power === Infinity || power === -Infinity) return __ntsc_math_ipow(1 / base, -exponent);
    return 1 / power;
  }
  if (base < 0) return NaN;
  if (exponent === 0.5) return __ntsc_math_sqrt(base);
  if (exponent === -0.5) return 1 / __ntsc_math_sqrt(base);
  return __ntsc_math_exp(exponent * __ntsc_math_log(base));
}

// --- Object statics and for...in ------------------------------------------------
// Own enumerable string keys in ECMAScript order (OrdinaryOwnPropertyKeys):
// array indices first, ascending, then the other keys in insertion order. A
// class instance holds its methods as copies of the class's `__methods` table
// and the internal `__class` key: neither is an own enumerable property in JS.

/** "0", "1", ... below 2^32 - 1 written canonically: an array index. */
function __ntsc_object_index_key(key: string): number {
  const length = __ntsc_string_byte_length_native(key);
  if (length === 0 || length > 10) return -1;
  if (length > 1 && byteAt(key, 0) === 48) return -1;
  let value = 0;
  for (let index = 0; index < length; index++) {
    const byte = byteAt(key, index);
    if (byte < 48 || byte > 57) return -1;
    value = value * 10 + (byte - 48);
  }
  return value < 4294967295 ? value : -1;
}

/** Where the elements of a list are. */
function __ntsc_object_list_data(list: unknown): number {
  return mem.readUsize(__ntsc_mem_value_address_native(list), 40);
}

/** The address of slot `index`: inside the object, or in the values that a descriptor of its own keeps outside (objects/runtime/expando.ts). */
function __ntsc_object_slot(address: usize, shape: usize, index: usize): number {
  const inline = mem.readUsize(address, 24);
  if (index < inline) return address + HEADER_BYTES + (mem.readUsize(address, 8) + index) * 8;
  return mem.readUsize(shape, -8) + (index - inline) * 8;
}

// What is listed of an object: its keys, its values or pairs of both.
const LIST_KEYS = 0;
const LIST_VALUES = 1;
const LIST_ENTRIES = 2;

// The four that follow run at each `Object.keys`, `values`, `entries` and copy, and are made only of numbers and raw memory (see `__ntsc_copy_pair`).

/** The array index that the text at `key` is, or -1. */
function __ntsc_list_index(key: usize): number {
  let value = 0;
  let length = 0;
  while (length < 11 && mem.readU8(key, length) >= 48 && mem.readU8(key, length) <= 57) {
    value = value * 10 + (mem.readU8(key, length) - 48);
    length += 1;
  }
  if (length === 0 || length > 10 || mem.readU8(key, length) !== 0 || (length > 1 && mem.readU8(key, 0) === 48)) return -1;
  return value < 4294967295 ? value : -1;
}

/** Whether the keys of the shape are listed as they are, in the order of the slots. `hidden`: the bytes of "__class", the key that only an instance has. */
function __ntsc_list_in_order(shape: usize, count: usize, hidden: usize): boolean {
  let lastIndex = -1;
  let named = false;
  for (let index = 0; index < count; index++) {
    const key = mem.readUsize(shape, 8 + index * 16);
    const first = mem.readU8(key, 0);
    const position = first >= 48 && first <= 57 ? __ntsc_list_index(key) : -1;
    if (position >= 0) {
      if (named || position <= lastIndex) return false;
      lastIndex = position;
    } else {
      if (first === 95 && __ntsc_copy_same_text(key, hidden)) return false;
      named = true;
    }
  }
  return true;
}

/** Whether slot `index` has a property: an optional field of a typed layout without its presence bit is absent. */
function __ntsc_list_has(address: usize, presence: usize, index: usize): boolean {
  if (presence === 0) return true;
  const at = mem.readUsize(presence, index * 16);
  const bit = mem.readUsize(presence, index * 16 + 8);
  return at < 0 || (mem.readU8(address, at + (bit >> 3)) & (1 << (bit & 7))) !== 0; // Little-endian on every target.
}

/**
 * The common object, walked once by position: `raw`, the list with its keys, which is only ours, becomes the answer in place. 0, with the list as it was, when the
 * order or the set of keys is not the one of the slots: a class instance, a key that is not listed (accessor, private), array indices out of order.
 * `hidden`: the address of the constant "__class".
 */
function __ntsc_list_run(address: usize, raw: usize, what: usize, hidden: usize): number {
  if (mem.readUsize(address, 0) !== OBJECT_KIND) return 0;
  const shape = mem.readUsize(address, 16);
  const count = mem.readUsize(raw, 24);
  if (shape === 0 || mem.readUsize(shape, 0) !== count) return shape === 0 && count === 0 ? 1 : 0;
  if (count === 0) return 1;
  if (!__ntsc_list_in_order(shape, count, mem.readUsize(hidden, 40))) return 0;
  if (what === LIST_ENTRIES) return 1; // Each one is a list of its own, which is made by who called.
  const presence = mem.readUsize(shape, 8 + count * 16);
  const data = mem.readUsize(raw, 40);
  let kept = 0;
  for (let index = 0; index < count; index++) {
    if (!__ntsc_list_has(address, presence, index)) continue;
    const from = what === LIST_VALUES ? __ntsc_object_slot(address, shape, index) : data + index * 8;
    mem.writeU32(data, kept * 8, mem.readU32(from, 0));
    mem.writeU32(data, kept * 8 + 4, mem.readU32(from, 4));
    kept += 1;
  }
  if (kept !== count) mem.writeUsize(raw, 24, kept);
  return 1;
}

/** The pairs of an object that `__ntsc_list_run` accepted, over its keys. */
function __ntsc_object_list_entries(value: unknown, raw: unknown[]): unknown[] {
  const address = __ntsc_mem_value_address_native(value);
  const shape = mem.readUsize(address, 16);
  const count = raw.length;
  if (count === 0) return raw;
  const presence = mem.readUsize(shape, 8 + count * 16);
  let kept = 0;
  for (let index = 0; index < count; index++) {
    if (!__ntsc_list_has(address, presence, index)) continue;
    const entry: unknown[] = [raw[index], undefined];
    mem.copy(__ntsc_object_list_data(entry) + 8, __ntsc_object_slot(address, shape, index), 8);
    raw[kept] = entry;
    kept += 1;
  }
  if (kept !== count) mem.writeUsize(__ntsc_mem_value_address_native(raw), 24, kept);
  return raw;
}

/** The own keys, values or entries of an object by position, or undefined when they go by name. */
function __ntsc_object_list(value: unknown, what: number): unknown[] | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const raw: unknown[] = __ntsc_json_object_keys_api(value);
  if (mem.wordBytes() !== 8) return undefined;
  const done = __ntsc_list_run(__ntsc_mem_value_address_native(value), __ntsc_mem_value_address_native(raw), what, __ntsc_mem_value_address_native("__class"));
  if (done === 0) return undefined;
  return what === LIST_ENTRIES ? __ntsc_object_list_entries(value, raw) : raw;
}

function __ntsc_object_own_keys(value: unknown): string[] {
  const listed = __ntsc_object_list(value, LIST_KEYS);
  if (listed !== undefined) return listed as string[];
  const out: string[] = [];
  if (typeof value === "string") {
    const length = value.length;
    for (let index = 0; index < length; index++) __ntsc_array_push_native(out, "" + index);
    return out;
  }
  if (Array.isArray(value)) {
    const length = value.length;
    for (let index = 0; index < length; index++) __ntsc_array_push_native(out, "" + index);
    return out;
  }
  if (typeof value !== "object" && typeof value !== "function") return out;
  if (value === null) return out;
  const raw = __ntsc_json_object_keys_api(value);
  const owner = __ntsc_json_plain_get_property_api<unknown>(value, "__class");
  const methods = owner !== undefined && owner !== null ? __ntsc_json_plain_get_property_api<unknown>(owner, "__methods") : undefined;
  const indices: number[] = [];
  const names: string[] = [];
  for (let index = 0; index < raw.length; index++) {
    const key = raw[index]!;
    if (key === "__class" && owner !== undefined) continue;
    // An optional field of a typed layout without its presence bit is absent.
    if (!(key in (value as Record<string, unknown>))) continue;
    if (methods !== undefined && methods !== null) {
      const method = __ntsc_json_plain_get_property_api<unknown>(methods, key);
      if (method !== undefined && __ntsc_json_plain_get_property_api<unknown>(value, key) === method) continue;
    }
    const position = __ntsc_object_index_key(key);
    if (position < 0) {
      __ntsc_array_push_native(names, key);
      continue;
    }
    // Insertion into the ascending run of indices.
    __ntsc_array_push_native(indices, position);
    let at = indices.length - 1;
    while (at > 0 && indices[at - 1]! > position) {
      indices[at] = indices[at - 1]!;
      at -= 1;
    }
    indices[at] = position;
  }
  for (let index = 0; index < indices.length; index++) __ntsc_array_push_native(out, "" + indices[index]!);
  for (let index = 0; index < names.length; index++) __ntsc_array_push_native(out, names[index]!);
  return out;
}

function __ntsc_object_require(value: unknown): void {
  if (value === null || value === undefined) throw new TypeError("Cannot convert undefined or null to object");
}

export function __ntsc_object_keys(value: unknown): string[] {
  __ntsc_object_require(value);
  return __ntsc_object_own_keys(value);
}

/** `for (k in v)`: no iteration for null/undefined (Object.keys would throw). */
export function __ntsc_object_for_in_keys(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  return __ntsc_object_own_keys(value);
}

function __ntsc_object_get(value: unknown, key: string): unknown {
  if (typeof value === "string") return value.charAt(__ntsc_object_index_key(key));
  if (Array.isArray(value)) return value[__ntsc_object_index_key(key)];
  return __ntsc_json_plain_get_property_api<unknown>(value, key);
}

export function __ntsc_object_values(value: unknown): unknown[] {
  const listed = __ntsc_object_list(value, LIST_VALUES);
  if (listed !== undefined) return listed;
  const keys = __ntsc_object_keys(value);
  const out: unknown[] = [];
  for (let index = 0; index < keys.length; index++) __ntsc_array_push_native(out, __ntsc_object_get(value, keys[index]!));
  return out;
}

export function __ntsc_object_entries(value: unknown): [string, unknown][] {
  const listed = __ntsc_object_list(value, LIST_ENTRIES);
  if (listed !== undefined) return listed as [string, unknown][];
  const keys = __ntsc_object_keys(value);
  const out: [string, unknown][] = [];
  for (let index = 0; index < keys.length; index++) {
    const key = keys[index]!;
    __ntsc_array_push_native(out, [key, __ntsc_object_get(value, key)]);
  }
  return out;
}

export function __ntsc_object_has_own(value: unknown, key: unknown): boolean {
  __ntsc_object_require(value);
  const name = "" + key;
  if (name === "length" && (typeof value === "string" || Array.isArray(value))) return true;
  const keys = __ntsc_object_own_keys(value);
  for (let index = 0; index < keys.length; index++) if (keys[index] === name) return true;
  return false;
}

/** `Object.is(a, b)`: `===`, but NaN is itself and 0 is not -0. */
export function __ntsc_object_is(left?: unknown, right?: unknown): boolean {
  if (left === right) return left !== 0 || 1 / (left as number) === 1 / (right as number);
  return left !== left && right !== right;
}

// ---- Copy by position. Two objects of compiled shapes always pair the same way: the pairing is worked out once per pair of shapes, by the key texts, and
// kept as byte offsets into the objects. What it does not cover (added keys, class instances, arrays, a key the target has not) goes by name, below.

const copyMalloc = foreign.lib("c").fn<(size: usize) => usize>("malloc");
const OBJECT_KIND = 1; // HeapKind.Object
const HEADER_BYTES = 32;
// The mark of a descriptor that belongs to one object (objects/runtime/expando.ts): its keys change, so no pairing holds.
const OWN_DESCRIPTOR = 87395438548312;

// A plan, after a word with its target shape: [bytes of its steps, or -1 when the pair goes by name], then the steps. A step: [from, to, bytes, the byte and the mask of the presence bit in the
// source, the same in the target]; a byte of 0 is no bit (the header is there). The known pairs are in an open table of (source shape, target shape, plan);
// a source shape of 0 is an empty place. The rest of a destructuring has, in the place of the target shape, the address of the constant text with the keys that
// stay behind, and its plan is made for the first target: another one with the same text goes by name. A program has a fixed set of shapes, so nothing here is given back.
const STEP_BYTES = 56;
const PAIR_BYTES = 24;
let copyTable = 0;
let copyPlaces = 0;
let copyPairs = 0;

function __ntsc_copy_same_text(left: usize, right: usize): boolean {
  let index = 0;
  while (mem.readU8(left, index) !== 0 && mem.readU8(left, index) === mem.readU8(right, index)) index += 1;
  return mem.readU8(left, index) === mem.readU8(right, index);
}

/** Whether `key` is one of the keys of a rest's constant text, each between two bytes of value 1. */
function __ntsc_copy_stays_behind(taken: usize, key: usize): boolean {
  const text = mem.readUsize(taken, 40); // The bytes of a constant string.
  let at = 0;
  while (mem.readU8(text, at) === 1) {
    at += 1;
    let index = 0;
    while (mem.readU8(key, index) !== 0 && mem.readU8(key, index) === mem.readU8(text, at + index)) index += 1;
    if (mem.readU8(key, index) === 0 && mem.readU8(text, at + index) === 1) return true;
    while (mem.readU8(text, at) > 1) at += 1;
  }
  return false;
}

/** Writes at `step` the byte and the mask of the presence bit of key `index` (0, 0 without one). */
function __ntsc_copy_presence(step: usize, shape: usize, index: usize): void {
  const table = mem.readUsize(shape, 8 + mem.readUsize(shape, 0) * 16);
  const at = table === 0 ? -1 : mem.readUsize(table, index * 16);
  const bit = at < 0 ? 0 : mem.readUsize(table, index * 16 + 8);
  mem.writeUsize(step, 0, at < 0 ? 0 : at + (bit >> 3)); // Little-endian on every target.
  mem.writeUsize(step, 8, at < 0 ? 0 : 1 << (bit & 7));
}

function __ntsc_copy_plan(source: unknown, from: number, fromShape: number, target: unknown, to: number, toShape: number, behind: number): number {
  const count = mem.readUsize(fromShape, 0);
  const targetCount = mem.readUsize(toShape, 0);
  const plan = copyMalloc(16 + count * STEP_BYTES) + 8;
  mem.writeUsize(plan, -8, toShape);
  mem.writeUsize(plan, 0, -1);
  if (typeof source !== "object" || typeof target !== "object") return plan; // A function: its shape says so.
  const keys = __ntsc_json_object_keys_api(source);
  if (keys.length !== count || count > mem.readUsize(from, 24) || targetCount > mem.readUsize(to, 24)) return plan;
  let end = 0;
  for (let index = 0; index < count; index++) {
    if (keys[index] === "__class") return plan;
    const key = mem.readUsize(fromShape, 8 + index * 16);
    if (behind !== 0 && __ntsc_copy_stays_behind(behind, key)) continue;
    let place = 0;
    while (place < targetCount && !__ntsc_copy_same_text(key, mem.readUsize(toShape, 8 + place * 16))) place += 1;
    if (place === targetCount) return plan;
    const step = plan + 8 + end;
    const at = HEADER_BYTES + (mem.readUsize(from, 8) + index) * 8;
    const goes = HEADER_BYTES + (mem.readUsize(to, 8) + place) * 8;
    mem.writeUsize(step, 0, at);
    mem.writeUsize(step, 8, goes);
    mem.writeUsize(step, 16, 8);
    __ntsc_copy_presence(step + 24, fromShape, index);
    __ntsc_copy_presence(step + 40, toShape, place);
    const last = step - STEP_BYTES;
    // Neighbours without presence bits go in one copy.
    if (end > 0 && mem.readUsize(step, 24) + mem.readUsize(step, 40) + mem.readUsize(last, 24) + mem.readUsize(last, 40) === 0
      && mem.readUsize(last, 0) + mem.readUsize(last, 16) === at && mem.readUsize(last, 8) + mem.readUsize(last, 16) === goes) {
      mem.writeUsize(last, 16, mem.readUsize(last, 16) + 8);
    } else end += STEP_BYTES;
  }
  mem.writeUsize(plan, 0, end);
  return plan;
}

// From here to `__ntsc_copy_whole` is what runs at each copy. It is made only of numbers and raw memory, which the emitter keeps in registers (llvm/emitter/README.md,
// "Numeric lane"): with one value of another kind in it, a copy costs four times as much. `NTSC_NUM_LANE_STATS=1` says whether they are still there.

/** The entry of the pair, or the empty one it goes to. Descriptors are aligned to 8 bytes, and the number of places is a power of two. */
function __ntsc_copy_pair(fromShape: usize, toShape: usize): number {
  let place = ((fromShape >> 3) * 5 + (toShape >> 3)) & (copyPlaces - 1);
  let pair = copyTable + place * PAIR_BYTES;
  while (mem.readUsize(pair, 0) !== 0 && (mem.readUsize(pair, 0) !== fromShape || mem.readUsize(pair, 8) !== toShape)) {
    place = (place + 1) & (copyPlaces - 1);
    pair = copyTable + place * PAIR_BYTES;
  }
  return pair;
}

/** Words of a heap object, each one in two halves: a whole one read as a number would lose its high bits. */
function __ntsc_copy_words(to: usize, from: usize, bytes: usize): number {
  for (let at = 0; at < bytes; at += 8) {
    mem.writeU32(to, at, mem.readU32(from, at));
    mem.writeU32(to, at + 4, mem.readU32(from, at + 4));
  }
  return bytes;
}

/** The shape of the plain object at `address`, or 0: not an object, one without a shape, or one whose keys change. */
function __ntsc_copy_shape(address: usize): number {
  if ((address & 7) !== 0 || address === 0 || mem.readUsize(address, 0) !== OBJECT_KIND) return 0;
  const shape = mem.readUsize(address, 16);
  return shape === 0 || mem.readUsize(shape, -16) === OWN_DESCRIPTOR ? 0 : shape;
}

/** Copies by the plan of the pair: 1, copied; 0, it goes by name; -1, there is no plan yet. */
function __ntsc_copy_run(to: usize, from: usize, behind: usize): number {
  const fromShape = __ntsc_copy_shape(from);
  const toShape = __ntsc_copy_shape(to);
  if (fromShape === 0 || toShape === 0) return 0;
  if (copyPlaces === 0) return -1;
  const pair = __ntsc_copy_pair(fromShape, behind === 0 ? toShape : behind);
  if (mem.readUsize(pair, 0) === 0) return -1;
  const plan = mem.readUsize(pair, 16);
  const bytes = mem.readUsize(plan, 0);
  if (bytes < 0 || (behind !== 0 && mem.readUsize(plan, -8) !== toShape)) return 0;
  const end = plan + 8 + bytes;
  for (let step = plan + 8; step < end; step += STEP_BYTES) {
    const fromByte = mem.readUsize(step, 24);
    if (fromByte !== 0 && (mem.readU8(from, fromByte) & mem.readUsize(step, 32)) === 0) continue; // An optional field that is absent.
    __ntsc_copy_words(to + mem.readUsize(step, 8), from + mem.readUsize(step, 0), mem.readUsize(step, 16));
    const toByte = mem.readUsize(step, 40);
    if (toByte !== 0) mem.writeU8(to, toByte, mem.readU8(to, toByte) | mem.readUsize(step, 48));
  }
  return 1;
}

/** The bytes of `{ ...source }`, a copy of the whole object; 0, it goes by name; -1, it is not known yet. */
function __ntsc_copy_whole(from: usize): number {
  const shape = __ntsc_copy_shape(from);
  if (shape === 0) return 0;
  if (copyPlaces === 0) return -1;
  const pair = __ntsc_copy_pair(shape, WHOLE);
  if (mem.readUsize(pair, 0) === 0) return -1;
  return mem.readUsize(pair, 16) === 0 ? 0 : HEADER_BYTES + (mem.readUsize(from, 8) + mem.readUsize(from, 24)) * 8;
}

/** Writes what is known of a pair that `__ntsc_copy_pair` did not find. */
function __ntsc_copy_learn(fromShape: usize, toShape: usize, known: usize): void {
  if (copyPairs * 2 >= copyPlaces) __ntsc_copy_grow();
  const pair = __ntsc_copy_pair(fromShape, toShape);
  mem.writeUsize(pair, 16, known);
  mem.writeUsize(pair, 0, fromShape);
  mem.writeUsize(pair, 8, toShape);
  copyPairs += 1;
}

function __ntsc_copy_grow(): void {
  const old = copyTable;
  const oldBytes = copyPlaces * PAIR_BYTES;
  copyPlaces = copyPlaces === 0 ? 32 : copyPlaces * 2;
  copyTable = copyMalloc(copyPlaces * PAIR_BYTES);
  mem.fill(copyTable, 0, copyPlaces * PAIR_BYTES);
  for (let at = 0; at < oldBytes; at += PAIR_BYTES) {
    const fromShape = mem.readUsize(old, at);
    if (fromShape !== 0) mem.copy(__ntsc_copy_pair(fromShape, mem.readUsize(old, at + 8)), old + at, PAIR_BYTES);
  }
}

/** Copies the own properties of `source` into `target` by position; false when they have to go by name. `behind`: the address of the text with the keys to leave, or 0. */
function __ntsc_object_copy_slots(target: unknown, source: unknown, behind: number): boolean {
  if (mem.wordBytes() !== 8) return false;
  const from = __ntsc_mem_value_address_native(source);
  const to = __ntsc_mem_value_address_native(target);
  const done = __ntsc_copy_run(to, from, behind);
  if (done >= 0) return done === 1;
  const fromShape = mem.readUsize(from, 16);
  const toShape = mem.readUsize(to, 16);
  __ntsc_copy_learn(fromShape, behind === 0 ? toShape : behind, __ntsc_copy_plan(source, from, fromShape, target, to, toShape, behind));
  return __ntsc_copy_run(to, from, behind) === 1;
}

// In the table of the pairs, the place of the target shape when what is asked is whether an object of the source shape is copied whole.
const WHOLE = 1;

/** Another object of the shape of `source` with the same in each slot. Undefined when `source` is not a plain object of a compiled shape. */
function __ntsc_object_twin(source: unknown): unknown {
  if (mem.wordBytes() !== 8) return undefined;
  const from = __ntsc_mem_value_address_native(source);
  let bytes = __ntsc_copy_whole(from);
  if (bytes < 0) {
    // What is not listed (a class, an accessor) is not copied, so such an object goes by name.
    const shape = mem.readUsize(from, 16);
    const keys = __ntsc_json_object_keys_api(source);
    const count = mem.readUsize(shape, 0);
    let whole = typeof source === "object" && keys.length === count && count <= mem.readUsize(from, 24);
    for (let index = 0; index < keys.length; index++) if (keys[index] === "__class") whole = false;
    __ntsc_copy_learn(shape, WHOLE, whole ? 1 : 0);
    bytes = __ntsc_copy_whole(from);
  }
  if (bytes === 0) return undefined;
  const twin = __ntsc_mem_heap_block_native(bytes);
  __ntsc_copy_words(__ntsc_mem_value_address_native(twin), __ntsc_mem_value_address_native(source), bytes);
  return twin;
}

/**
 * `{ ...source` where the type of the literal is a type parameter, which gives it nothing to be laid out by: the object that goes on being made. By name each key would be
 * added to an empty one, and what came out would be read by name for the rest of its life.
 */
export function __ntsc_object_spread_open(source: unknown): unknown {
  return __ntsc_object_twin(source) ?? __ntsc_object_spread({}, source);
}

/** The own properties of `source` into `target`, which is the result: later ones win, null and undefined give nothing. */
export function __ntsc_object_spread(target: unknown, source: unknown): unknown {
  if (source === null || source === undefined || __ntsc_object_copy_slots(target, source, 0)) return target;
  const keys = __ntsc_object_own_keys(source);
  for (let at = 0; at < keys.length; at++) {
    const key = keys[at]!;
    __ntsc_json_plain_set_property_api(target, key, __ntsc_object_get(source, key));
  }
  return target;
}

/** `taken`: the keys, each between two `\u0001`; `""`, none. */
function __ntsc_object_is_taken(taken: string, key: string): boolean {
  return taken !== "" && taken.byteIndexOf("\u0001" + key + "\u0001") >= 0;
}

/** `{ a, ...rest } = source` into the object being made: what `source` has, declared by its type or not, besides the keys in `taken`, a constant text. */
export function __ntsc_object_rest(target: unknown, source: unknown, taken: string): unknown {
  return __ntsc_object_copy_slots(target, source, __ntsc_mem_value_address_native(taken)) ? target : __ntsc_object_rest_by_name(target, source, taken);
}

/** The same with a `taken` that is made at each run (`{ [key]: value, ...rest }`). */
export function __ntsc_object_rest_by_name(target: unknown, source: unknown, taken: string): unknown {
  const keys = __ntsc_object_keys(source);
  for (let at = 0; at < keys.length; at++) {
    const key = keys[at]!;
    if (!__ntsc_object_is_taken(taken, key)) __ntsc_json_plain_set_property_api(target, key, __ntsc_object_get(source, key));
  }
  return target;
}

/** `{ ...source, key: value }`: a property written after a spread. */
export function __ntsc_object_put(target: unknown, key: string, value: unknown): unknown {
  __ntsc_json_plain_set_property_api(target, key, value);
  return target;
}

export function __ntsc_object_assign(target: unknown, ...sources: unknown[]): unknown {
  __ntsc_object_require(target);
  for (let index = 0; index < sources.length; index++) __ntsc_object_spread(target, sources[index]);
  return target;
}

/** `Object.fromEntries(list)`: a new object with each [key, value] pair of the array. */
export function __ntsc_object_from_entries(entries: unknown): unknown {
  const out: Record<string, unknown> = {};
  const list = entries as unknown[];
  for (let index = 0; index < list.length; index++) {
    const entry = list[index] as unknown[];
    __ntsc_json_plain_set_property_api(out, "" + entry[0], entry[1]);
  }
  return out;
}

/** The UTF-8 bytes of one code point, as the byte string a ts-native string is. */
function __ntsc_string_utf8(code: number): string {
  if (code < 0x80) return __ntsc_string_from_code_unit_native(code);
  if (code < 0x800) {
    return __ntsc_string_from_code_unit_native(0xc0 | (code >> 6)) +
      __ntsc_string_from_code_unit_native(0x80 | (code & 0x3f));
  }
  if (code < 0x10000) {
    // The first byte of half of a surrogate pair is cut from a literal that is marked as one: `+` then joins two halves.
    const lead = code >= 0xd800 && code <= 0xdfff ? __ntsc_string_slice_native("\ud800", 0, 1) : __ntsc_string_from_code_unit_native(0xe0 | (code >> 12));
    return lead +
      __ntsc_string_from_code_unit_native(0x80 | ((code >> 6) & 0x3f)) +
      __ntsc_string_from_code_unit_native(0x80 | (code & 0x3f));
  }
  return __ntsc_string_from_code_unit_native(0xf0 | Math.floor(code / 0x40000)) +
    __ntsc_string_from_code_unit_native(0x80 | ((code >> 12) & 0x3f)) +
    __ntsc_string_from_code_unit_native(0x80 | ((code >> 6) & 0x3f)) +
    __ntsc_string_from_code_unit_native(0x80 | (code & 0x3f));
}

/** `String.fromCodePoint(...codes)`: a RangeError for anything but an integer in 0..0x10FFFF. */
export function __ntsc_string_from_code_point(...codes: unknown[]): string {
  let out = "";
  for (let index = 0; index < codes.length; index++) {
    const code = __ntsc_to_number(codes[index]);
    if (!(code >= 0 && code <= 0x10ffff && Math.floor(code) === code)) {
      throw new RangeError("Invalid code point " + codes[index]);
    }
    out = out + __ntsc_string_utf8(code);
  }
  return out;
}

/**
 * `String.fromCharCode(...units)`: each argument is a UTF-16 code unit
 * (ToUint16); a surrogate pair is one code point.
 */
export function __ntsc_string_from_char_code(...units: unknown[]): string {
  let out = "";
  let index = 0;
  while (index < units.length) {
    const unit = __ntsc_to_number(units[index]);
    const code = unit === unit && unit !== Infinity && unit !== -Infinity ? ((Math.trunc(unit) % 0x10000) + 0x10000) % 0x10000 : 0;
    index += 1;
    if (code >= 0xd800 && code <= 0xdbff && index < units.length) {
      const nextUnit = __ntsc_to_number(units[index]);
      const next = nextUnit === nextUnit && nextUnit !== Infinity && nextUnit !== -Infinity ? ((Math.trunc(nextUnit) % 0x10000) + 0x10000) % 0x10000 : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out = out + __ntsc_string_utf8(0x10000 + (code - 0xd800) * 0x400 + (next - 0xdc00));
        index += 1;
        continue;
      }
    }
    out = out + __ntsc_string_utf8(code);
  }
  return out;
}

// --- encodeURIComponent / encodeURI / decodeURIComponent / decodeURI ----------
// ECMAScript's Encode and Decode over the string's UTF-8 bytes: a byte outside
// the unescaped set is %XX (uppercase), and a decoded escape group must be one
// well-formed UTF-8 sequence, or URIError "URI malformed". The url and
// querystring runtimes call these.

const __NTSC_URI_HEX = "0123456789ABCDEF";

/** A-Z a-z 0-9 - _ . ! ~ * ' ( ), plus ; / ? : @ & = + $ , # for encodeURI. */
function __ntsc_uri_unescaped(byte: number, reserved: boolean): boolean {
  if ((byte >= 65 && byte <= 90) || (byte >= 97 && byte <= 122) || (byte >= 48 && byte <= 57)) return true;
  if (byte === 45 || byte === 95 || byte === 46 || byte === 33 || byte === 126 || byte === 42 || byte === 39 || byte === 40 || byte === 41) {
    return true;
  }
  return reserved && __ntsc_uri_reserved(byte);
}

function __ntsc_uri_reserved(byte: number): boolean {
  return byte === 59 || byte === 47 || byte === 63 || byte === 58 || byte === 64 || byte === 38 || byte === 61 ||
    byte === 43 || byte === 36 || byte === 44 || byte === 35;
}

function __ntsc_uri_hex_value(byte: number): number {
  if (byte >= 48 && byte <= 57) return byte - 48;
  if (byte >= 65 && byte <= 70) return byte - 55;
  if (byte >= 97 && byte <= 102) return byte - 87;
  return -1;
}

/** The byte of the `%XX` at `index`, or -1 when it is cut short or not hex. */
function __ntsc_uri_escape_at(text: string, index: number, length: number): number {
  if (index + 2 >= length || __ntsc_string_byte_at_native(text, index) !== 37) return -1;
  const high = __ntsc_uri_hex_value(__ntsc_string_byte_at_native(text, index + 1));
  const low = __ntsc_uri_hex_value(__ntsc_string_byte_at_native(text, index + 2));
  return high < 0 || low < 0 ? -1 : high * 16 + low;
}

/** Written once, in a text of the size it will have: ASCII, for what is not is an escape. */
function __ntsc_uri_encode(text: string, reserved: boolean): string {
  const length = __ntsc_string_byte_length_native(text);
  let size = length;
  for (let index = 0; index < length; index++) {
    const byte = __ntsc_string_byte_at_native(text, index);
    if (__ntsc_uri_unescaped(byte, reserved)) continue;
    // Half of a surrogate pair has no UTF-8 form.
    if (byte === 0xed && __ntsc_string_byte_at_native(text, index + 1) >= 0xa0) throw new URIError("URI malformed");
    size += 2;
  }
  if (size === length) return text;
  const out: string = __ntsc_string_from_bytes_native(0, size), bytes = __ntsc_string_data_address_native(out);
  let at = 0;
  for (let index = 0; index < length; index++) {
    const byte = __ntsc_string_byte_at_native(text, index);
    if (__ntsc_uri_unescaped(byte, reserved)) {
      mem.writeU8(bytes, at, byte);
      at += 1;
      continue;
    }
    mem.writeU8(bytes, at, 37);
    mem.writeU8(bytes, at + 1, __ntsc_string_byte_at_native(__NTSC_URI_HEX, byte >> 4));
    mem.writeU8(bytes, at + 2, __ntsc_string_byte_at_native(__NTSC_URI_HEX, byte & 15));
    at += 3;
  }
  return out;
}

/** The result is no longer than the text, so it is written over one copy of it. */
function __ntsc_uri_decode(text: string, reserved: boolean): string {
  const length = __ntsc_string_byte_length_native(text);
  let index = 0;
  while (index < length && __ntsc_string_byte_at_native(text, index) !== 37) index += 1;
  if (index === length) return text;
  const out: string = __ntsc_string_slice_native(text, 0, length), bytes = __ntsc_string_data_address_native(out);
  let at = index;
  while (index < length) {
    const code = __ntsc_string_byte_at_native(text, index);
    const first = code === 37 ? __ntsc_uri_escape_at(text, index, length) : code;
    if (first < 0) throw new URIError("URI malformed");
    mem.writeU8(bytes, at, first);
    if (code !== 37) {
      index += 1;
      at += 1;
      continue;
    }
    let size = 1, escapes = 1;
    if (first >= 0x80) {
      size = first >= 0xc0 && first <= 0xdf ? 2 : first >= 0xe0 && first <= 0xef ? 3 : first >= 0xf0 && first <= 0xf7 ? 4 : 0;
      for (let next = 1; next < size; next++) {
        const byte = __ntsc_uri_escape_at(text, index + next * 3, length);
        if (byte < 0) throw new URIError("URI malformed");
        mem.writeU8(bytes, at + next, byte);
      }
      if (size === 0 || __ntsc_string_utf8_sequence(out, at) !== size) throw new URIError("URI malformed");
      escapes = size;
    } else if (reserved && __ntsc_uri_reserved(first)) {
      // decodeURI keeps an escaped reserved character as its escape.
      size = 3;
      for (let next = 0; next < 3; next++) mem.writeU8(bytes, at + next, __ntsc_string_byte_at_native(text, index + next));
    }
    index += escapes * 3;
    at += size;
  }
  return __ntsc_string_seal_native(at === length ? out : __ntsc_string_slice_native(out, 0, at));
}

/**
 * `new AggregateError(errors, message)`: the native error (made by the
 * lowering) gets `errors`, the values of the iterable (an array, or a
 * string's characters); anything else is V8's TypeError.
 */
export function __ntsc_aggregate_error_init(errors: unknown, error: unknown): unknown {
  const list: unknown[] = [];
  if (Array.isArray(errors)) {
    const items = errors as unknown[];
    let index = 0;
    while (index < items.length) {
      __ntsc_array_push_native(list, items[index]);
      index += 1;
    }
  } else if (typeof errors === "string") {
    const length = __ntsc_string_byte_length_native(errors);
    let index = 0;
    while (index < length) {
      const size = __ntsc_string_utf8_sequence(errors, index);
      const step = size > 0 ? size : 1;
      __ntsc_array_push_native(list, __ntsc_string_slice_native(errors, index, index + step));
      index += step;
    }
  } else {
    throw new TypeError(__ntsc_not_iterable_text(errors) + " is not iterable (cannot read property Symbol(Symbol.iterator))");
  }
  __ntsc_json_plain_set_property_api(error, "errors", list);
  return error;
}

/** How V8 names a value that is not iterable: `undefined`, `object null`, `number 5`, `object`. */
function __ntsc_not_iterable_text(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null) return "object null";
  if (typeof value === "number" || typeof value === "boolean") return typeof value + " " + value;
  if (typeof value === "function") return "function";
  return "object";
}

/** `String` as a value (`xs.map(String)`): what `String(x)` lowers to. */
export function __ntsc_string_of(value?: unknown): string {
  return "" + value;
}

/** `Boolean` as a value (`xs.filter(Boolean)`): what `Boolean(x)` lowers to. */
export function __ntsc_boolean_of(value?: unknown): boolean {
  return !!value;
}

export function __ntsc_encode_uri_component(value?: unknown): string {
  return __ntsc_uri_encode("" + value, false);
}

export function __ntsc_encode_uri(value?: unknown): string {
  return __ntsc_uri_encode("" + value, true);
}

export function __ntsc_decode_uri_component(value?: unknown): string {
  return __ntsc_uri_decode("" + value, false);
}

export function __ntsc_decode_uri(value?: unknown): string {
  return __ntsc_uri_decode("" + value, true);
}

// Math.random: xorshift128 (Marsaglia) on four 32-bit words, seeded once from
// two allocations' addresses (ASLR differs per run). A Math.random, not a
// source for secrets (Node's is not one either). No clock: this runtime is in
// every program that converts numbers, and native:time is not in all of them.
let __ntsc_random_x = 0;
let __ntsc_random_y = 0;
let __ntsc_random_z = 0;
let __ntsc_random_w = 0;
let __ntsc_random_ready = false;

function __ntsc_random_next(): number {
  const t = __ntsc_random_x ^ (__ntsc_random_x << 11);
  __ntsc_random_x = __ntsc_random_y;
  __ntsc_random_y = __ntsc_random_z;
  __ntsc_random_z = __ntsc_random_w;
  __ntsc_random_w = (__ntsc_random_w ^ (__ntsc_random_w >>> 19)) ^ (t ^ (t >>> 8));
  return __ntsc_random_w >>> 0;
}

/**
 * `fn.bind(thisValue, ...bound)` (KNOWN_ISSUES §120): a new function that calls
 * fn with `this` = thisValue and the bound arguments before its own.
 */
export function __ntsc_function_bind(
  target: (...args: unknown[]) => unknown,
  thisValue: unknown,
  bound: unknown[],
): (...args: unknown[]) => unknown {
  if (typeof target !== "function") throw new TypeError("Bind must be called on a function");
  return (...args: unknown[]): unknown => target.apply(thisValue, [...bound, ...args]);
}

/** `Math.random()`: a number in [0, 1) with 53 random bits. */
export function __ntsc_math_random(): number {
  if (!__ntsc_random_ready) {
    const first = __ntsc_mem_value_address_native({ seed: 1 });
    const second = __ntsc_mem_value_address_native([first]);
    __ntsc_random_x = (first % 4294967296) | 0;
    __ntsc_random_y = (second % 4294967296) | 0;
    __ntsc_random_z = 0x2545f491 ^ (Math.floor(first / 4294967296) | 0);
    __ntsc_random_w = 0x6c078965 ^ (Math.floor(second / 4096) | 0);
    if ((__ntsc_random_x | __ntsc_random_y | __ntsc_random_z | __ntsc_random_w) === 0) __ntsc_random_w = 1;
    __ntsc_random_ready = true;
    for (let warm = 0; warm < 16; warm++) __ntsc_random_next();
  }
  const high = __ntsc_random_next() >>> 5;
  const low = __ntsc_random_next() >>> 6;
  return (high * 67108864 + low) / 9007199254740992;
}


// --- Symbol ------------------------------------------------------------------------------

/**
 * A symbol: an object whose FIRST key is `__ntsc_symbol`, which the emitter's
 * typeof recognizes ("symbol"), as it recognizes a class by `__classKind`.
 * Each Symbol() is a new object, so it equals only itself. String(s) and
 * s.toString() give "Symbol(description)" (KNOWN_ISSUES §226).
 */
type __NtscSymbol = { __ntsc_symbol: boolean; description: string | undefined; toString: () => string };

export function __ntsc_symbol_create(description?: unknown): __NtscSymbol {
  return {
    __ntsc_symbol: true,
    description: description === undefined ? undefined : "" + description,
    // A method of the literal (ToPrimitive finds it; a function value in the slot it does not).
    toString(): string {
      return "Symbol(" + (this.description === undefined ? "" : this.description) + ")";
    },
  };
}

// The global registry of Symbol.for, by key (made on first use: no allocation at load).
let __ntsc_symbol_registry_keys: string[] | undefined = undefined;
let __ntsc_symbol_registry_values: __NtscSymbol[] | undefined = undefined;

export function __ntsc_symbol_for(key?: unknown): __NtscSymbol {
  const text = "" + key;
  if (__ntsc_symbol_registry_keys === undefined) {
    __ntsc_symbol_registry_keys = [];
    __ntsc_symbol_registry_values = [];
  }
  const keys = __ntsc_symbol_registry_keys!;
  const values = __ntsc_symbol_registry_values!;
  for (let index = 0; index < keys.length; index++) if (keys[index] === text) return values[index]!;
  const symbol = __ntsc_symbol_create(text);
  __ntsc_array_push_native(keys, text);
  __ntsc_array_push_native(values, symbol);
  return symbol;
}

export function __ntsc_symbol_key_for(symbol: unknown): string | undefined {
  if (typeof symbol !== "symbol") throw new TypeError(String(symbol) + " is not a symbol");
  const keys = __ntsc_symbol_registry_keys;
  const values = __ntsc_symbol_registry_values;
  if (keys === undefined || values === undefined) return undefined;
  for (let index = 0; index < values.length; index++) if ((values[index] as unknown) === symbol) return keys[index];
  return undefined;
}
