/**
 * Number::toString(10) of ECMAScript for doubles: the shortest decimal digits
 * that read back to the same double (Burger & Dybvig's free-format algorithm,
 * "Printing Floating-Point Numbers Quickly and Accurately", PLDI 1996, with
 * exact big integers), laid out as JavaScript does (`0.000001`, `1e-7`,
 * `123456789012345680000`, `1e+21`). Woven into executables; the emitter calls it
 * for boxed doubles (tagged integers keep the integer conversion of the runtime
 * core). It builds every string from character codes: no number-to-string
 * coercion may happen in here (it would call back into this function), and it
 * uses only native:ts intrinsics (no string or globals runtime is woven for it).
 */
import { abi } from "native:ffi";
import type { f64, i32, usize } from "native:ffi";
import { mem } from "native:mem";
import {
  __ntsc_array_push_native,
  __ntsc_string_data_address_native,
  __ntsc_string_from_bytes_native,
  __ntsc_string_from_code_unit_native,
} from "native:ts";
import {
  __NTSC_FMT_BASE,
  __ntsc_fmt_big,
  __ntsc_fmt_compare,
  __ntsc_fmt_mul_pow10,
  __ntsc_fmt_mul_pow2,
  __ntsc_fmt_mul_small,
  __ntsc_fmt_trim,
} from "./limbs.ts";

export function __ntsc_fmt_copy(a: number[]): number[] {
  const out: number[] = [];
  let index = 0;
  while (index < a.length) {
    __ntsc_array_push_native(out, a[index]!);
    index += 1;
  }
  return out;
}

function __ntsc_fmt_add(a: number[], b: number[]): number[] {
  const out: number[] = [];
  let carry = 0;
  let index = 0;
  const length = a.length > b.length ? a.length : b.length;
  while (index < length) {
    const sum = (index < a.length ? a[index]! : 0) + (index < b.length ? b[index]! : 0) + carry;
    if (sum >= __NTSC_FMT_BASE) {
      __ntsc_array_push_native(out, sum - __NTSC_FMT_BASE);
      carry = 1;
    } else {
      __ntsc_array_push_native(out, sum);
      carry = 0;
    }
    index += 1;
  }
  if (carry > 0) __ntsc_array_push_native(out, carry);
  return out;
}

/** a - b for a >= b, in place. */
function __ntsc_fmt_sub(a: number[], b: number[]): void {
  let borrow = 0;
  let index = 0;
  while (index < a.length) {
    let difference = a[index]! - (index < b.length ? b[index]! : 0) - borrow;
    if (difference < 0) {
      difference += __NTSC_FMT_BASE;
      borrow = 1;
    } else {
      borrow = 0;
    }
    a[index] = difference;
    index += 1;
  }
  __ntsc_fmt_trim(a);
}

// Out value of __ntsc_fmt_shortest: the decimal point position (value = 0.d1d2... * 10^k).
export let __ntsc_fmt_point = 0;

/** The decimal point position of the last __ntsc_fmt_shortest result. */
export function __ntsc_fmt_last_point(): number {
  return __ntsc_fmt_point;
}

/** The shortest round-trip digits of a finite double v > 0. */
export function __ntsc_fmt_shortest(v: number): number[] {
  // v = f * 2^e with f a 53-bit integer (or a subnormal's smaller one).
  let m = v;
  let e = 0;
  while (m >= 9007199254740992) {
    m = m / 2;
    e += 1;
  }
  while (m < 4503599627370496 && e > -1074) {
    m = m * 2;
    e -= 1;
  }
  const f = m;
  const even = f % 2 === 0;
  const hidden = f === 4503599627370496;
  let r: number[];
  let s: number[];
  let mPlus: number[];
  let mMinus: number[];
  if (e >= 0) {
    if (!hidden) {
      r = __ntsc_fmt_big(f);
      __ntsc_fmt_mul_pow2(r, e + 1);
      s = __ntsc_fmt_big(2);
      mPlus = __ntsc_fmt_big(1);
      __ntsc_fmt_mul_pow2(mPlus, e);
      mMinus = __ntsc_fmt_copy(mPlus);
    } else {
      r = __ntsc_fmt_big(f);
      __ntsc_fmt_mul_pow2(r, e + 2);
      s = __ntsc_fmt_big(4);
      mPlus = __ntsc_fmt_big(1);
      __ntsc_fmt_mul_pow2(mPlus, e + 1);
      mMinus = __ntsc_fmt_big(1);
      __ntsc_fmt_mul_pow2(mMinus, e);
    }
  } else if (e === -1074 || !hidden) {
    r = __ntsc_fmt_big(f);
    __ntsc_fmt_mul_small(r, 2);
    s = __ntsc_fmt_big(1);
    __ntsc_fmt_mul_pow2(s, 1 - e);
    mPlus = __ntsc_fmt_big(1);
    mMinus = __ntsc_fmt_big(1);
  } else {
    r = __ntsc_fmt_big(f);
    __ntsc_fmt_mul_small(r, 4);
    s = __ntsc_fmt_big(1);
    __ntsc_fmt_mul_pow2(s, 2 - e);
    mPlus = __ntsc_fmt_big(2);
    mMinus = __ntsc_fmt_big(1);
  }

  // Estimate k = ceil(log10 v) from the binary exponent (never too high), then fix it up.
  const bits = e + 52;
  let k = Math.ceil(bits * 0.30102999566398114 - 1e-10);
  if (k >= 0) {
    __ntsc_fmt_mul_pow10(s, k);
  } else {
    __ntsc_fmt_mul_pow10(r, -k);
    __ntsc_fmt_mul_pow10(mPlus, -k);
    __ntsc_fmt_mul_pow10(mMinus, -k);
  }
  // Raise k while v >= 10^k (the estimate can be low by a few).
  for (;;) {
    const high = __ntsc_fmt_compare(__ntsc_fmt_add(r, mPlus), s);
    if (even ? high >= 0 : high > 0) {
      __ntsc_fmt_mul_small(s, 10);
      k += 1;
    } else {
      break;
    }
  }
  // Lower k while v < 10^(k-1) (the estimate can be high for subnormals).
  for (;;) {
    const scaledS = __ntsc_fmt_copy(s);
    const tenR = __ntsc_fmt_copy(r);
    __ntsc_fmt_mul_small(tenR, 10);
    const tenPlus = __ntsc_fmt_copy(mPlus);
    __ntsc_fmt_mul_small(tenPlus, 10);
    const high = __ntsc_fmt_compare(__ntsc_fmt_add(tenR, tenPlus), scaledS);
    if (even ? high >= 0 : high > 0) break;
    __ntsc_fmt_mul_small(r, 10);
    __ntsc_fmt_mul_small(mPlus, 10);
    __ntsc_fmt_mul_small(mMinus, 10);
    k -= 1;
  }
  __ntsc_fmt_point = k;

  const digits: number[] = [];
  for (;;) {
    __ntsc_fmt_mul_small(r, 10);
    __ntsc_fmt_mul_small(mPlus, 10);
    __ntsc_fmt_mul_small(mMinus, 10);
    let digit = 0;
    while (__ntsc_fmt_compare(r, s) >= 0) {
      __ntsc_fmt_sub(r, s);
      digit += 1;
    }
    const low = __ntsc_fmt_compare(r, mMinus);
    const tc1 = even ? low <= 0 : low < 0;
    const high = __ntsc_fmt_compare(__ntsc_fmt_add(r, mPlus), s);
    const tc2 = even ? high >= 0 : high > 0;
    if (!tc1 && !tc2) {
      __ntsc_array_push_native(digits, digit);
      continue;
    }
    if (tc1 && tc2) {
      const twiceR = __ntsc_fmt_copy(r);
      __ntsc_fmt_mul_small(twiceR, 2);
      if (__ntsc_fmt_compare(twiceR, s) >= 0) digit += 1;
    } else if (tc2) {
      digit += 1;
    }
    __ntsc_array_push_native(digits, digit);
    break;
  }
  return digits;
}

export function __ntsc_fmt_digit_text(digits: number[], from: number, to: number): string {
  let out = "";
  let index = from;
  while (index < to) {
    out = out + __ntsc_string_from_code_unit_native(48 + digits[index]!);
    index += 1;
  }
  return out;
}

export function __ntsc_fmt_zeros(count: number): string {
  let out = "";
  let index = 0;
  while (index < count) {
    out = out + "0";
    index += 1;
  }
  return out;
}

export function __ntsc_fmt_integer_text(integer: number): string {
  if (integer === 0) return "0";
  let out = "";
  let rest = integer;
  while (rest > 0) {
    const digit = rest % 10;
    out = __ntsc_string_from_code_unit_native(48 + digit) + out;
    rest = (rest - digit) / 10;
  }
  return out;
}

// --- Number::toString(10) sem alocar nada alem da string -------------------------------------------------
//
// `__ntsc_number_format` e o caminho de TODA conversao de double para texto (concatenacao, template,
// String(x), console.log). Montava o texto por etapas: um `number[]` por inteiro grande (r, s, m+, m-,
// copias para cada comparacao, os digitos) e uma string por digito e por emenda — ~21 alocacoes de heap
// e ~20 brutas por conversao. Aqui os mesmos inteiros grandes (limbs de 24 bits, a mesma aritmetica)
// vivem num buffer BRUTO de 2 KiB obtido uma vez (os bytes de uma string de modulo, cujo endereco o
// runtime le: nunca escapa), o texto e escrito em bytes na posicao final e a string nasce UMA vez de
// `__ntsc_string_from_bytes_native`: 1 alocacao de heap + 1 bruta por conversao. Single-thread: o buffer
// e compartilhado e nenhuma chamada de volta ao usuario acontece no meio.
//
// Mapa do buffer: 6 regioes de 64 limbs u32 (R, S, M+, M-, T, U) em [0, 1536), o comprimento de cada uma
// em [1536, 1560) e os 64 bytes do texto em [1600, 1664). O maior valor usa ~48 limbs (subnormal minimo).

const __NTSC_NF_R = 0;
const __NTSC_NF_S = 1;
const __NTSC_NF_MP = 2;
const __NTSC_NF_MM = 3;
const __NTSC_NF_T = 4;
const __NTSC_NF_U = 5;
const __NTSC_NF_LENGTHS = 1536;
const __NTSC_NF_OUT = 1600;
const __NTSC_NF_BITS = 1700;
// Sign, up to 21 places, the point and the digit before it: less than this.
const __NTSC_NF_SHORT_END = 40;

let __ntsc_nf_scratch = 0;
// Mantem vivo (raiz do GC) o objeto que dona o buffer.
let __ntsc_nf_scratch_text = "";

function __ntsc_nf_init(): void {
  let text = "0123456789abcdef0123456789abcdef";
  let size = 32;
  while (size < 2048) {
    text = text + text;
    size = size * 2;
  }
  __ntsc_nf_scratch_text = text;
  __ntsc_nf_scratch = __ntsc_string_data_address_native(text);
}

function __ntsc_nf_len(g: i32): number {
  return mem.readU32(__ntsc_nf_scratch, __NTSC_NF_LENGTHS + g * 4);
}

function __ntsc_nf_set_len(g: i32, length: i32): void {
  mem.writeU32(__ntsc_nf_scratch, __NTSC_NF_LENGTHS + g * 4, length);
}

function __ntsc_nf_limb(g: i32, index: i32): number {
  return mem.readU32(__ntsc_nf_scratch, g * 256 + index * 4);
}

function __ntsc_nf_set_limb(g: i32, index: i32, value: f64): void {
  mem.writeU32(__ntsc_nf_scratch, g * 256 + index * 4, value);
}

/** g = value, para um inteiro 0 <= value < 2^53. */
function __ntsc_nf_from(g: i32, value: f64): void {
  let length = 0;
  let rest = value;
  while (rest > 0) {
    const low = rest % __NTSC_FMT_BASE;
    __ntsc_nf_set_limb(g, length, low);
    length += 1;
    rest = (rest - low) / __NTSC_FMT_BASE;
  }
  __ntsc_nf_set_len(g, length);
}

function __ntsc_nf_copy(to: i32, from: i32): void {
  const length = __ntsc_nf_len(from);
  let index = 0;
  while (index < length) {
    __ntsc_nf_set_limb(to, index, __ntsc_nf_limb(from, index));
    index += 1;
  }
  __ntsc_nf_set_len(to, length);
}

/** g * k para 0 <= k <= 2^24, no lugar. */
function __ntsc_nf_mul_small(g: i32, k: i32): void {
  const count = __ntsc_nf_len(g);
  let length = count;
  let carry = 0;
  let index = 0;
  while (index < count) {
    const product = __ntsc_nf_limb(g, index) * k + carry;
    const low = product % __NTSC_FMT_BASE;
    __ntsc_nf_set_limb(g, index, low);
    carry = (product - low) / __NTSC_FMT_BASE;
    index += 1;
  }
  while (carry > 0) {
    const low = carry % __NTSC_FMT_BASE;
    __ntsc_nf_set_limb(g, length, low);
    length += 1;
    carry = (carry - low) / __NTSC_FMT_BASE;
  }
  __ntsc_nf_set_len(g, length);
}

function __ntsc_nf_mul_pow2(g: i32, exponent: i32): void {
  let rest = exponent;
  while (rest >= 24) {
    __ntsc_nf_mul_small(g, __NTSC_FMT_BASE);
    rest -= 24;
  }
  let factor = 1;
  while (rest > 0) {
    factor = factor * 2;
    rest -= 1;
  }
  if (factor > 1) __ntsc_nf_mul_small(g, factor);
}

function __ntsc_nf_mul_pow10(g: i32, exponent: i32): void {
  let rest = exponent;
  while (rest >= 7) {
    __ntsc_nf_mul_small(g, 10000000);
    rest -= 7;
  }
  let factor = 1;
  while (rest > 0) {
    factor = factor * 10;
    rest -= 1;
  }
  if (factor > 1) __ntsc_nf_mul_small(g, factor);
}

/** a += b, no lugar (a e b distintos). */
function __ntsc_nf_add_assign(a: i32, b: i32): void {
  const lengthA = __ntsc_nf_len(a);
  const lengthB = __ntsc_nf_len(b);
  const length = lengthA > lengthB ? lengthA : lengthB;
  let carry = 0;
  let index = 0;
  while (index < length) {
    const sum = (index < lengthA ? __ntsc_nf_limb(a, index) : 0) + (index < lengthB ? __ntsc_nf_limb(b, index) : 0) + carry;
    if (sum >= __NTSC_FMT_BASE) {
      __ntsc_nf_set_limb(a, index, sum - __NTSC_FMT_BASE);
      carry = 1;
    } else {
      __ntsc_nf_set_limb(a, index, sum);
      carry = 0;
    }
    index += 1;
  }
  if (carry > 0) {
    __ntsc_nf_set_limb(a, length, carry);
    __ntsc_nf_set_len(a, length + 1);
  } else {
    __ntsc_nf_set_len(a, length);
  }
}

/** a -= b para a >= b, no lugar. */
function __ntsc_nf_sub(a: i32, b: i32): void {
  const lengthA = __ntsc_nf_len(a);
  const lengthB = __ntsc_nf_len(b);
  let borrow = 0;
  let index = 0;
  while (index < lengthA) {
    let difference = __ntsc_nf_limb(a, index) - (index < lengthB ? __ntsc_nf_limb(b, index) : 0) - borrow;
    if (difference < 0) {
      difference += __NTSC_FMT_BASE;
      borrow = 1;
    } else {
      borrow = 0;
    }
    __ntsc_nf_set_limb(a, index, difference);
    index += 1;
  }
  let length = lengthA;
  while (length > 0 && __ntsc_nf_limb(a, length - 1) === 0) length -= 1;
  __ntsc_nf_set_len(a, length);
}

function __ntsc_nf_compare(a: i32, b: i32): number {
  const lengthA = __ntsc_nf_len(a);
  const lengthB = __ntsc_nf_len(b);
  if (lengthA !== lengthB) return lengthA < lengthB ? -1 : 1;
  let index = lengthA - 1;
  while (index >= 0) {
    const left = __ntsc_nf_limb(a, index);
    const right = __ntsc_nf_limb(b, index);
    if (left !== right) return left < right ? -1 : 1;
    index -= 1;
  }
  return 0;
}

function __ntsc_nf_write(offset: i32, byte: i32): void {
  mem.writeU8(__ntsc_nf_scratch, __NTSC_NF_OUT + offset, byte);
}

// These three take and give only numbers, which is what lets the compiler keep every step of them in the registers: one boolean or text
// among the arguments, and each digit is a box in the heap.

/**
 * The fewest decimal places that say 10^-6 <= v < 10^15 with up to 15 digits, which is nearly every number a program writes, and at
 * `whole` those digits; -1 when 15 do not say it.
 *
 * Two decimals of 15 digits never read back to the same double, so one that reads back to `v` is the one with the shortest digits,
 * and the fewest places leave no zero at its end. The digits and `power` (up to 10^21) are exact in a double, and so their division
 * is `v` exactly when the decimal reads back to it.
 */
function __ntsc_nf_places(v: f64, whole: usize): number {
  let places = 0;
  let power = 1;
  let scaled = v;
  let digits = Math.floor(scaled + 0.5);
  while (scaled < 1000000000000000 && digits / power !== v) {
    places += 1;
    power = power * 10;
    scaled = v * power;
    digits = Math.floor(scaled + 0.5);
  }
  if (scaled >= 1000000000000000) return -1;
  mem.writeF64(whole, 0, digits);
  return places;
}

/**
 * The digits of 0 <= v < 10^15 rounded to 0 <= places <= 15, half up of the exact value as `toFixed` asks, at `whole`; -1 when the
 * product cannot tell the side of the half it is on, or passes 10^15. The product is the exact one but for half of its last bit.
 */
function __ntsc_nf_rounded(v: f64, places: i32, whole: usize): number {
  let power = 1;
  let index = 0;
  while (index < places) {
    power = power * 10;
    index += 1;
  }
  const scaled = v * power;
  if (scaled >= 1000000000000000) return -1;
  const digits = Math.floor(scaled);
  const beyond = scaled - digits - 0.5;
  const doubt = scaled * 2.220446049250313e-16;
  if (beyond <= doubt && -beyond <= doubt) return -1;
  mem.writeF64(whole, 0, beyond > 0 ? digits + 1 : digits);
  return places;
}

/** Writes at `end`, from the last one to the first, the digits at `whole` with `places` after the point; gives where they start. */
function __ntsc_nf_decimal(whole: usize, places: i32, minus: i32, end: i32): number {
  let rest = mem.readF64(whole, 0);
  let at = end;
  let written = 0;
  while (rest > 0 || written <= places) {
    if (written === places && places > 0) {
      at -= 1;
      mem.writeU8(at, 0, 46);
    }
    const next = Math.floor(rest / 10);
    at -= 1;
    mem.writeU8(at, 0, 48 + (rest - next * 10));
    rest = next;
    written += 1;
  }
  if (minus > 0) {
    at -= 1;
    mem.writeU8(at, 0, 45);
  }
  return at;
}

function __ntsc_nf_text(places: number, minus: number): string {
  const end = __ntsc_nf_scratch + __NTSC_NF_OUT + __NTSC_NF_SHORT_END;
  const at = __ntsc_nf_decimal(__ntsc_nf_scratch + __NTSC_NF_BITS, places, minus, end);
  return __ntsc_string_from_bytes_native(at, end - at);
}

/** `toFixed` of 0 <= v with its sign; "" when it takes the exact digits to say it. Nothing here allocates but the text. */
export function __ntsc_nf_fixed(v: number, places: number, minus: number): string {
  if (places > 15) return "";
  if (__ntsc_nf_scratch === 0) __ntsc_nf_init();
  return __ntsc_nf_rounded(v, places, __ntsc_nf_scratch + __NTSC_NF_BITS) < 0 ? "" : __ntsc_nf_text(places, minus);
}

/** Number::toString(10); `negativeZero` is how -0 prints ("0", or "-0" for console.log). */
export function __ntsc_number_format(x: number, negativeZero: string): string {
  if (x !== x) return "NaN";
  if (x === Infinity) return "Infinity";
  if (x === -Infinity) return "-Infinity";
  if (x === 0) return 1 / x === -Infinity ? negativeZero : "0";
  if (__ntsc_nf_scratch === 0) __ntsc_nf_init();
  const negative = x < 0;
  const v = negative ? -x : x;
  if (v >= 0.000001 && v < 1000000000000000) {
    const places = __ntsc_nf_places(v, __ntsc_nf_scratch + __NTSC_NF_BITS);
    if (places >= 0) return __ntsc_nf_text(places, negative ? 1 : 0);
  }

  // v = f * 2^e com f inteiro de 53 bits (ou o menor de um subnormal), lido dos bits do double: sem
  // laco de multiplicacoes (cada `m * 2` fracionario custaria uma caixa).
  mem.writeF64(__ntsc_nf_scratch, __NTSC_NF_BITS, v);
  const low32 = mem.readU32(__ntsc_nf_scratch, __NTSC_NF_BITS);
  const high32 = mem.readU32(__ntsc_nf_scratch, __NTSC_NF_BITS + 4);
  const biased = Math.floor(high32 / 1048576);
  const mantissaHigh = high32 - biased * 1048576;
  let f = 0;
  let e = 0;
  if (biased === 0) {
    f = mantissaHigh * 4294967296 + low32;
    e = -1074;
  } else {
    f = (mantissaHigh + 1048576) * 4294967296 + low32;
    e = biased - 1075;
  }
  const even = f % 2 === 0;
  const hidden = f === 4503599627370496;
  if (e >= 0) {
    if (!hidden) {
      __ntsc_nf_from(__NTSC_NF_R, f);
      __ntsc_nf_mul_pow2(__NTSC_NF_R, e + 1);
      __ntsc_nf_from(__NTSC_NF_S, 2);
      __ntsc_nf_from(__NTSC_NF_MP, 1);
      __ntsc_nf_mul_pow2(__NTSC_NF_MP, e);
      __ntsc_nf_copy(__NTSC_NF_MM, __NTSC_NF_MP);
    } else {
      __ntsc_nf_from(__NTSC_NF_R, f);
      __ntsc_nf_mul_pow2(__NTSC_NF_R, e + 2);
      __ntsc_nf_from(__NTSC_NF_S, 4);
      __ntsc_nf_from(__NTSC_NF_MP, 1);
      __ntsc_nf_mul_pow2(__NTSC_NF_MP, e + 1);
      __ntsc_nf_from(__NTSC_NF_MM, 1);
      __ntsc_nf_mul_pow2(__NTSC_NF_MM, e);
    }
  } else if (e === -1074 || !hidden) {
    __ntsc_nf_from(__NTSC_NF_R, f);
    __ntsc_nf_mul_small(__NTSC_NF_R, 2);
    __ntsc_nf_from(__NTSC_NF_S, 1);
    __ntsc_nf_mul_pow2(__NTSC_NF_S, 1 - e);
    __ntsc_nf_from(__NTSC_NF_MP, 1);
    __ntsc_nf_from(__NTSC_NF_MM, 1);
  } else {
    __ntsc_nf_from(__NTSC_NF_R, f);
    __ntsc_nf_mul_small(__NTSC_NF_R, 4);
    __ntsc_nf_from(__NTSC_NF_S, 1);
    __ntsc_nf_mul_pow2(__NTSC_NF_S, 2 - e);
    __ntsc_nf_from(__NTSC_NF_MP, 2);
    __ntsc_nf_from(__NTSC_NF_MM, 1);
  }

  // k = ceil(log10 v) estimado pelo expoente binario (nunca alto demais), depois corrigido.
  const bits = e + 52;
  let k = Math.ceil(bits * 0.30102999566398114 - 1e-10);
  if (k >= 0) {
    __ntsc_nf_mul_pow10(__NTSC_NF_S, k);
  } else {
    __ntsc_nf_mul_pow10(__NTSC_NF_R, -k);
    __ntsc_nf_mul_pow10(__NTSC_NF_MP, -k);
    __ntsc_nf_mul_pow10(__NTSC_NF_MM, -k);
  }
  // Sobe k enquanto v >= 10^k (a estimativa pode ficar baixa por alguns).
  for (;;) {
    __ntsc_nf_copy(__NTSC_NF_T, __NTSC_NF_R);
    __ntsc_nf_add_assign(__NTSC_NF_T, __NTSC_NF_MP);
    const high = __ntsc_nf_compare(__NTSC_NF_T, __NTSC_NF_S);
    if (even ? high >= 0 : high > 0) {
      __ntsc_nf_mul_small(__NTSC_NF_S, 10);
      k += 1;
    } else {
      break;
    }
  }
  // Desce k enquanto v < 10^(k-1) (a estimativa pode ficar alta para subnormais).
  for (;;) {
    __ntsc_nf_copy(__NTSC_NF_T, __NTSC_NF_R);
    __ntsc_nf_mul_small(__NTSC_NF_T, 10);
    __ntsc_nf_copy(__NTSC_NF_U, __NTSC_NF_MP);
    __ntsc_nf_mul_small(__NTSC_NF_U, 10);
    __ntsc_nf_add_assign(__NTSC_NF_T, __NTSC_NF_U);
    const high = __ntsc_nf_compare(__NTSC_NF_T, __NTSC_NF_S);
    if (even ? high >= 0 : high > 0) break;
    __ntsc_nf_mul_small(__NTSC_NF_R, 10);
    __ntsc_nf_mul_small(__NTSC_NF_MP, 10);
    __ntsc_nf_mul_small(__NTSC_NF_MM, 10);
    k -= 1;
  }

  // Posicao final de cada digito, ja que k (o ponto decimal) e conhecido antes de gerar. Modo 0: inteiro ou
  // com ponto dentro dos digitos (0 < k <= 21); modo 1: "0.000ddd" (-6 < k <= 0); modo 2: "d.ddde+xx".
  const start = negative ? 1 : 0;
  if (negative) __ntsc_nf_write(0, 45);
  const mode = k > 0 && k <= 21 ? 0 : k > -6 && k <= 0 ? 1 : 2;
  let prefix = start;
  if (mode === 1) {
    __ntsc_nf_write(start, 48);
    __ntsc_nf_write(start + 1, 46);
    let zero = 0;
    while (zero < -k) {
      __ntsc_nf_write(start + 2 + zero, 48);
      zero += 1;
    }
    prefix = start + 2 - k;
  }

  let count = 0;
  for (;;) {
    __ntsc_nf_mul_small(__NTSC_NF_R, 10);
    __ntsc_nf_mul_small(__NTSC_NF_MP, 10);
    __ntsc_nf_mul_small(__NTSC_NF_MM, 10);
    let digit = 0;
    while (__ntsc_nf_compare(__NTSC_NF_R, __NTSC_NF_S) >= 0) {
      __ntsc_nf_sub(__NTSC_NF_R, __NTSC_NF_S);
      digit += 1;
    }
    const low = __ntsc_nf_compare(__NTSC_NF_R, __NTSC_NF_MM);
    const tc1 = even ? low <= 0 : low < 0;
    __ntsc_nf_copy(__NTSC_NF_T, __NTSC_NF_R);
    __ntsc_nf_add_assign(__NTSC_NF_T, __NTSC_NF_MP);
    const high = __ntsc_nf_compare(__NTSC_NF_T, __NTSC_NF_S);
    const tc2 = even ? high >= 0 : high > 0;
    let last = false;
    if (tc1 || tc2) {
      last = true;
      if (tc1 && tc2) {
        __ntsc_nf_copy(__NTSC_NF_T, __NTSC_NF_R);
        __ntsc_nf_mul_small(__NTSC_NF_T, 2);
        // Halfway between two texts that both read back to v: the even digit, as V8 does.
        const half = __ntsc_nf_compare(__NTSC_NF_T, __NTSC_NF_S);
        if (half > 0 || (half === 0 && digit % 2 === 1)) digit += 1;
      } else if (tc2) {
        digit += 1;
      }
    }
    // Digito `count` na sua posicao final.
    let position = prefix + count;
    if (mode === 0 && count >= k) position = prefix + count + 1;
    if (mode === 2 && count >= 1) position = prefix + count + 1;
    __ntsc_nf_write(position, 48 + digit);
    count += 1;
    if (last) break;
  }

  let length = 0;
  if (mode === 0) {
    if (count <= k) {
      let at = count;
      while (at < k) {
        __ntsc_nf_write(prefix + at, 48);
        at += 1;
      }
      length = prefix + k;
    } else {
      __ntsc_nf_write(prefix + k, 46);
      length = prefix + count + 1;
    }
  } else if (mode === 1) {
    length = prefix + count;
  } else {
    length = prefix + count;
    if (count > 1) {
      __ntsc_nf_write(prefix + 1, 46);
      length = prefix + count + 1;
    }
    const exponent = k - 1;
    const magnitude = exponent < 0 ? -exponent : exponent;
    __ntsc_nf_write(length, 101);
    __ntsc_nf_write(length + 1, exponent < 0 ? 45 : 43);
    const width = magnitude >= 100 ? 3 : magnitude >= 10 ? 2 : 1;
    let rest = magnitude;
    let at = width - 1;
    while (at >= 0) {
      const digit = rest % 10;
      __ntsc_nf_write(length + 2 + at, 48 + digit);
      rest = (rest - digit) / 10;
      at -= 1;
    }
    length = length + 2 + width;
  }
  return __ntsc_string_from_bytes_native(__ntsc_nf_scratch + __NTSC_NF_OUT, length);
}

/** The runtime core's conversion of a boxed double (string concatenation, templates, String()). */
@abi("value")
function ntsc_number_format_runtime(x: number): string {
  return __ntsc_number_format(x, "0");
}

/** console.log's conversion of a double: as toString, but -0 prints "-0" (util.inspect). */
@abi("value")
function ntsc_number_format_console_runtime(x: number): string {
  return __ntsc_number_format(x, "-0");
}
