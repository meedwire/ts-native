/**
 * Exact big integers for reading and writing numbers (number-read.ts, number-format.ts, number-methods.ts):
 * little-endian arrays of 24-bit limbs, so every limb product plus carry stays exact in a double.
 * A limb is written with the native store: `a[index] = low` would bring the whole of the store by any key into every
 * program that reads a number.
 */
import { __ntsc_array_push_native, __ntsc_array_set_native } from "native:ts";

export const __NTSC_FMT_BASE = 16777216;

export function __ntsc_fmt_big(value: number): number[] {
  const limbs: number[] = [];
  let rest = value;
  while (rest > 0) {
    const low = rest % __NTSC_FMT_BASE;
    __ntsc_array_push_native(limbs, low);
    rest = (rest - low) / __NTSC_FMT_BASE;
  }
  return limbs;
}

export function __ntsc_fmt_trim(a: number[]): void {
  while (a.length > 0 && a[a.length - 1] === 0) a.length = a.length - 1;
}

/** a * k for 0 <= k <= 2^24, in place. */
export function __ntsc_fmt_mul_small(a: number[], k: number): void {
  let carry = 0;
  let index = 0;
  while (index < a.length) {
    const product = a[index]! * k + carry;
    const low = product % __NTSC_FMT_BASE;
    __ntsc_array_set_native(a, index, low);
    carry = (product - low) / __NTSC_FMT_BASE;
    index += 1;
  }
  while (carry > 0) {
    const low = carry % __NTSC_FMT_BASE;
    __ntsc_array_push_native(a, low);
    carry = (carry - low) / __NTSC_FMT_BASE;
  }
}

export function __ntsc_fmt_mul_pow2(a: number[], exponent: number): void {
  let rest = exponent;
  while (rest >= 24) {
    __ntsc_fmt_mul_small(a, __NTSC_FMT_BASE);
    rest -= 24;
  }
  let factor = 1;
  while (rest > 0) {
    factor = factor * 2;
    rest -= 1;
  }
  if (factor > 1) __ntsc_fmt_mul_small(a, factor);
}

export function __ntsc_fmt_mul_pow10(a: number[], exponent: number): void {
  let rest = exponent;
  while (rest >= 7) {
    __ntsc_fmt_mul_small(a, 10000000);
    rest -= 7;
  }
  let factor = 1;
  while (rest > 0) {
    factor = factor * 10;
    rest -= 1;
  }
  if (factor > 1) __ntsc_fmt_mul_small(a, factor);
}

export function __ntsc_fmt_compare(a: number[], b: number[]): number {
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  let index = a.length - 1;
  while (index >= 0) {
    const left = a[index]!;
    const right = b[index]!;
    if (left !== right) return left < right ? -1 : 1;
    index -= 1;
  }
  return 0;
}
