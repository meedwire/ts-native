/**
 * RFC 7748 X25519 field arithmetic and Montgomery ladder on raw machine words.
 * Elements are sixteen little-endian 16-bit limbs (radix 2^16) in a borrowed
 * arena; every intermediate stays below 2^32, so the same code is exact on
 * 32-bit words (ARMv7) and 64-bit words. Values are kept "loosely reduced":
 * normalized limbs, value < 2^256, congruent mod p = 2^255 - 19; only the
 * final encoding reduces fully. Loops have fixed trip counts and selections are
 * masks: nothing branches on the scalar or on field values.
 */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
"use raw";

const LIMB_MASK = 65535;
const FIELD_BYTES = 32;
/** 2^256 = 38 (mod p). */
const WRAP = 38;
/** a24 = 121665 = 2^16 + 56129: the low half multiplies, the high half shifts one limb. */
const A24_LOW = 56129;

// Arena layout, in bytes: fifteen elements, then the 32-limb product.
const X1 = 0;
const X2 = 32;
const Z2 = 64;
const X3 = 96;
const Z3 = 128;
const FA = 160;
const FAA = 192;
const FB = 224;
const FBB = 256;
const FE = 288;
const FC = 320;
const FD = 352;
const FDA = 384;
const FCB = 416;
const T0 = 448;
const T1 = 480;
const PRODUCT = 512;
// Total 576 bytes: X25519_ARENA_BYTES in x25519.ts (a raw module constant read
// from the Value lane would be a raw word, not a Number).

/** out + carry·2^256 ≡ out + 38·carry: two passes absorb any carry below 2^17. */
function foldCarry(field: ptr, carry: i32): void {
  let pending = carry * WRAP;
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < 16; k++) {
      const value = mem.readU16(field, k * 2) + pending;
      mem.writeU16(field, k * 2, value & LIMB_MASK);
      pending = value >>> 16;
    }
    pending = pending * WRAP;
  }
}

function fieldMultiply(arena: ptr, out: i32, left: i32, right: i32): void {
  const product = arena + PRODUCT;
  const a = arena + left;
  const b = arena + right;
  for (let k = 0; k < 16; k++) mem.writeU16(product, k * 2, 0);
  // Row i adds a[i]·b into product[i..i+15] and sets product[i+16] to its carry:
  // limb + (2^16-1)^2 + carry never exceeds 2^32 - 1.
  for (let i = 0; i < 16; i++) {
    const factor = mem.readU16(a, i * 2);
    let carry = 0;
    for (let j = 0; j < 16; j++) {
      const offset = (i + j) * 2;
      const value = mem.readU16(product, offset) + factor * mem.readU16(b, j * 2) + carry;
      mem.writeU16(product, offset, value & LIMB_MASK);
      carry = value >>> 16;
    }
    mem.writeU16(product, (i + 16) * 2, carry);
  }
  const result = arena + out;
  let carry = 0;
  for (let k = 0; k < 16; k++) {
    const value = mem.readU16(product, k * 2) + WRAP * mem.readU16(product, (k + 16) * 2) + carry;
    mem.writeU16(result, k * 2, value & LIMB_MASK);
    carry = value >>> 16;
  }
  foldCarry(result, carry);
}

function fieldSquare(arena: ptr, out: i32, input: i32): void {
  fieldMultiply(arena, out, input, input);
}

function fieldAdd(arena: ptr, out: i32, left: i32, right: i32): void {
  const a = arena + left;
  const b = arena + right;
  const result = arena + out;
  let carry = 0;
  for (let k = 0; k < 16; k++) {
    const value = mem.readU16(a, k * 2) + mem.readU16(b, k * 2) + carry;
    mem.writeU16(result, k * 2, value & LIMB_MASK);
    carry = value >>> 16;
  }
  foldCarry(result, carry);
}

/** a - b ≡ (a - b mod 2^256) - 38·borrow; a second borrow leaves limbs ≥ 2^256 - 38. */
function fieldSubtract(arena: ptr, out: i32, left: i32, right: i32): void {
  const a = arena + left;
  const b = arena + right;
  const result = arena + out;
  let borrow = 0;
  for (let k = 0; k < 16; k++) {
    const value = mem.readU16(a, k * 2) - mem.readU16(b, k * 2) - borrow;
    mem.writeU16(result, k * 2, value & LIMB_MASK);
    borrow = (value >> 31) & 1;
  }
  let pending = borrow * WRAP;
  for (let k = 0; k < 16; k++) {
    const value = mem.readU16(result, k * 2) - pending;
    mem.writeU16(result, k * 2, value & LIMB_MASK);
    pending = (value >> 31) & 1;
  }
  mem.writeU16(result, 0, mem.readU16(result, 0) - pending * WRAP);
}

/** out = input · 121665 = input·56129 + (input << 16). */
function fieldMultiplyA24(arena: ptr, out: i32, input: i32): void {
  const a = arena + input;
  const result = arena + out;
  let carry = 0;
  let previous = 0;
  for (let k = 0; k < 16; k++) {
    const limb = mem.readU16(a, k * 2);
    const value = limb * A24_LOW + previous + carry;
    mem.writeU16(result, k * 2, value & LIMB_MASK);
    carry = value >>> 16;
    previous = limb;
  }
  foldCarry(result, previous + carry);
}

function fieldCopy(arena: ptr, out: i32, input: i32): void {
  for (let k = 0; k < 16; k++) mem.writeU16(arena + out, k * 2, mem.readU16(arena + input, k * 2));
}

function fieldSet(arena: ptr, out: i32, small: i32): void {
  for (let k = 0; k < 16; k++) mem.writeU16(arena + out, k * 2, 0);
  mem.writeU16(arena + out, 0, small);
}

/** Swap two elements iff `bit` is 1, by mask. */
function fieldSwap(arena: ptr, left: i32, right: i32, bit: i32): void {
  const mask = (0 - bit) & LIMB_MASK;
  for (let k = 0; k < 16; k++) {
    const a = mem.readU16(arena + left, k * 2);
    const b = mem.readU16(arena + right, k * 2);
    const change = (a ^ b) & mask;
    mem.writeU16(arena + left, k * 2, a ^ change);
    mem.writeU16(arena + right, k * 2, b ^ change);
  }
}

function fieldSquareTimes(arena: ptr, out: i32, input: i32, times: i32): void {
  fieldSquare(arena, out, input);
  for (let i = 1; i < times; i++) fieldSquare(arena, out, out);
}

/** input^(p-2) = input^(2^255 - 21): 254 squarings and 11 multiplications. */
function fieldInvert(arena: ptr, out: i32, input: i32): void {
  const z11 = FA; const z9 = FAA; const t = FB;
  const z5 = FBB; const z10 = FE; const z20 = FC; const z50 = FD; const z100 = FDA; const z250 = FCB;
  fieldSquare(arena, z11, input);            // z^2
  fieldSquareTimes(arena, t, z11, 2);        // z^8
  fieldMultiply(arena, z9, t, input);        // z^9
  fieldMultiply(arena, z11, z9, z11);        // z^11
  fieldSquare(arena, t, z11);                // z^22
  fieldMultiply(arena, z5, t, z9);           // z^(2^5 - 1)
  fieldSquareTimes(arena, t, z5, 5);
  fieldMultiply(arena, z10, t, z5);          // z^(2^10 - 1)
  fieldSquareTimes(arena, t, z10, 10);
  fieldMultiply(arena, z20, t, z10);         // z^(2^20 - 1)
  fieldSquareTimes(arena, t, z20, 20);
  fieldMultiply(arena, t, t, z20);           // z^(2^40 - 1)
  fieldSquareTimes(arena, t, t, 10);
  fieldMultiply(arena, z50, t, z10);         // z^(2^50 - 1)
  fieldSquareTimes(arena, t, z50, 50);
  fieldMultiply(arena, z100, t, z50);        // z^(2^100 - 1)
  fieldSquareTimes(arena, t, z100, 100);
  fieldMultiply(arena, t, t, z100);          // z^(2^200 - 1)
  fieldSquareTimes(arena, t, t, 50);
  fieldMultiply(arena, z250, t, z50);        // z^(2^250 - 1)
  fieldSquareTimes(arena, t, z250, 5);       // z^(2^255 - 32)
  fieldMultiply(arena, out, t, z11);         // z^(2^255 - 21)
}

/** Fully reduce mod p and write 32 little-endian bytes. */
function fieldEncode(arena: ptr, input: i32, output: ptr): void {
  const field = arena + input;
  // Twice fold bit 255 (2^255 = 19): the value ends below 2^255.
  for (let pass = 0; pass < 2; pass++) {
    const top = mem.readU16(field, 30) >>> 15;
    mem.writeU16(field, 30, mem.readU16(field, 30) & 32767);
    let pending = top * 19;
    for (let k = 0; k < 16; k++) {
      const value = mem.readU16(field, k * 2) + pending;
      mem.writeU16(field, k * 2, value & LIMB_MASK);
      pending = value >>> 16;
    }
  }
  // value >= p iff value + 19 reaches 2^255; then the answer is value + 19 - 2^255.
  const plus = arena + T1;
  let carry = 19;
  for (let k = 0; k < 16; k++) {
    const value = mem.readU16(field, k * 2) + carry;
    mem.writeU16(plus, k * 2, value & LIMB_MASK);
    carry = value >>> 16;
  }
  const reduced = mem.readU16(plus, 30) >>> 15;
  mem.writeU16(plus, 30, mem.readU16(plus, 30) & 32767);
  const keep = (reduced - 1) & LIMB_MASK;
  const take = (0 - reduced) & LIMB_MASK;
  for (let k = 0; k < 16; k++) {
    const limb = (mem.readU16(field, k * 2) & keep) | (mem.readU16(plus, k * 2) & take);
    mem.writeU8(output, k * 2, limb & 255);
    mem.writeU8(output, k * 2 + 1, limb >>> 8);
  }
}

/**
 * `scalar`: 32 clamped bytes; `point`: 32-byte u-coordinate (high bit ignored);
 * `output`: 32 bytes; `arena`: 576 bytes, owned and erased by the caller.
 */
export function x25519LadderRaw(scalar: ptr, point: ptr, output: ptr, arena: ptr): void {
  for (let k = 0; k < 16; k++) {
    const limb = mem.readU8(point, k * 2) | (mem.readU8(point, k * 2 + 1) << 8);
    mem.writeU16(arena + X1, k * 2, limb);
  }
  mem.writeU16(arena + X1, 30, mem.readU16(arena + X1, 30) & 32767);
  fieldSet(arena, X2, 1);
  fieldSet(arena, Z2, 0);
  fieldCopy(arena, X3, X1);
  fieldSet(arena, Z3, 1);
  let swap = 0;
  for (let t: i32 = 254; t >= 0; t--) {
    const bit = (mem.readU8(scalar, t >> 3) >> (t & 7)) & 1;
    swap = swap ^ bit;
    fieldSwap(arena, X2, X3, swap);
    fieldSwap(arena, Z2, Z3, swap);
    swap = bit;
    fieldAdd(arena, FA, X2, Z2);
    fieldSquare(arena, FAA, FA);
    fieldSubtract(arena, FB, X2, Z2);
    fieldSquare(arena, FBB, FB);
    fieldSubtract(arena, FE, FAA, FBB);
    fieldAdd(arena, FC, X3, Z3);
    fieldSubtract(arena, FD, X3, Z3);
    fieldMultiply(arena, FDA, FD, FA);
    fieldMultiply(arena, FCB, FC, FB);
    fieldAdd(arena, T0, FDA, FCB);
    fieldSquare(arena, X3, T0);
    fieldSubtract(arena, T0, FDA, FCB);
    fieldSquare(arena, T1, T0);
    fieldMultiply(arena, Z3, X1, T1);
    fieldMultiply(arena, X2, FAA, FBB);
    fieldMultiplyA24(arena, T0, FE);
    fieldAdd(arena, T1, FAA, T0);
    fieldMultiply(arena, Z2, FE, T1);
  }
  fieldSwap(arena, X2, X3, swap);
  fieldSwap(arena, Z2, Z3, swap);
  fieldInvert(arena, T0, Z2);
  fieldMultiply(arena, T0, X2, T0);
  fieldEncode(arena, T0, output);
}
abi.c(x25519LadderRaw);
