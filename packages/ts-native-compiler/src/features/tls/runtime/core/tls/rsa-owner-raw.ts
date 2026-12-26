/** Fixed-width RSA owner arithmetic over borrowed, little-endian u16 limbs.
 * All input/output pointers belong to the caller; this module allocates nothing.
 * Callers validate spans and lengths before entering these C-ABI raw functions. */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
"use raw";

const LIMB_BITS = 16;
const MASK = 65535;

/** Bit length of a validated positive DER integer. Eight fixed steps inspect
 * its first byte; the remaining byte count is a caller-validated width. */
export function integerBitLengthRaw(input: ptr, start: i32, end: i32): i32 {
  const first: i32 = mem.readU8(input, start);
  let bits: i32 = 0;
  let seen: i32 = 0;
  for (let shift: i32 = 0; shift < 8; shift++) {
    seen |= (first >> (7 - shift)) & 1;
    bits += seen;
  }
  return (end - start - 1) * 8 + bits;
}
abi.c(integerBitLengthRaw);

/** Copy a validated big-endian positive DER integer into exactly limbCount limbs. */
export function copyIntegerRaw(input: ptr, start: i32, end: i32, out: ptr, limbCount: i32): void {
  for (let i = 0; i < limbCount; i++) mem.writeU16(out, i * 2, 0);
  const byteCount = end - start;
  for (let i = 0; i < byteCount; i++) {
    const offset = (i >> 1) * 2;
    const octet = mem.readU8(input, end - 1 - i);
    const previous = mem.readU16(out, offset);
    mem.writeU16(out, offset, previous | (octet << ((i & 1) * 8)));
  }
}
abi.c(copyIntegerRaw);

/** Right-align a validated big-endian exponent in a fixed-width byte slot. */
export function copyExponentRaw(input: ptr, start: i32, end: i32, out: ptr, byteCount: i32): void {
  for (let i = 0; i < byteCount; i++) mem.writeU8(out, i, 0);
  const padding = byteCount - (end - start);
  for (let i = start; i < end; i++) mem.writeU8(out, padding + i - start, mem.readU8(input, i));
}
abi.c(copyExponentRaw);

/** Return -1, 0, or +1 without a limb-dependent early exit. Equal widths required. */
export function compareRaw(a: ptr, b: ptr, length: i32): i32 {
  let borrowAB = 0;
  let borrowBA = 0;
  for (let i = 0; i < length; i++) {
    const left = mem.readU16(a, i * 2);
    const right = mem.readU16(b, i * 2);
    borrowAB = ((left - right - borrowAB) >> 31) & 1;
    borrowBA = ((right - left - borrowBA) >> 31) & 1;
  }
  return borrowBA - borrowAB;
}
abi.c(compareRaw);

/** Equality with zero-extension to the longer public length. Returns 0 or 1. */
export function equalRaw(a: ptr, b: ptr, aLength: i32, bLength: i32): i32 {
  const length = aLength > bLength ? aLength : bLength;
  let difference = 0;
  for (let i = 0; i < length; i++) {
    const left = i < aLength ? mem.readU16(a, i * 2) : 0;
    const right = i < bLength ? mem.readU16(b, i * 2) : 0;
    difference |= left ^ right;
  }
  return 1 ^ (((difference | (0 - difference)) >> 31) & 1);
}
abi.c(equalRaw);

/** Return 0 for all-zero limbs, otherwise 1; fixed work for the public length. */
export function nonzeroRaw(a: ptr, length: i32): i32 {
  let aggregate = 0;
  for (let i = 0; i < length; i++) aggregate |= mem.readU16(a, i * 2);
  return ((aggregate | (0 - aggregate)) >> 31) & 1;
}
abi.c(nonzeroRaw);

/** Check the CRT output's range and public-exponent recovery with fixed work.
 * Caller provides public signatureLength >= length; result is a rejection bit. */
export function verifySignatureRaw(signature: ptr, signatureLength: i32,
  modulus: ptr, recovered: ptr, representative: ptr, length: i32): i32 {
  let excess = 0;
  for (let i = length; i < signatureLength; i++) excess |= mem.readU16(signature, i * 2);
  let borrow = 0;
  let difference = 0;
  for (let i = 0; i < length; i++) {
    const offset = i * 2;
    const low = mem.readU16(signature, offset);
    borrow = ((low - mem.readU16(modulus, offset) - borrow) >> 31) & 1;
    difference |= mem.readU16(recovered, offset) ^ mem.readU16(representative, offset);
  }
  const excessBit = ((excess | (0 - excess)) >> 31) & 1;
  const differenceBit = ((difference | (0 - difference)) >> 31) & 1;
  return excessBit | (1 - borrow) | differenceBit;
}
abi.c(verifySignatureRaw);

/** Write a-b modulo 2^(16*length), returning its final borrow. */
export function subtractRaw(a: ptr, b: ptr, out: ptr, length: i32): i32 {
  let borrow = 0;
  for (let i = 0; i < length; i++) {
    const difference = mem.readU16(a, i * 2) - mem.readU16(b, i * 2) - borrow;
    mem.writeU16(out, i * 2, difference & MASK);
    borrow = (difference >> 31) & 1;
  }
  return borrow;
}
abi.c(subtractRaw);

/** Select second when useSecond is 1; output may alias either input. */
export function selectRaw(out: ptr, first: ptr, second: ptr, useSecond: i32, length: i32): void {
  const mask = (0 - useSecond) & MASK;
  for (let i = 0; i < length; i++) {
    const offset = i * 2;
    const left = mem.readU16(first, offset);
    const right = mem.readU16(second, offset);
    mem.writeU16(out, offset, (left & (MASK ^ mask)) | (right & mask));
  }
}
abi.c(selectRaw);

/** Add zero-extended b into a in place; return final carry. */
export function addRaw(a: ptr, b: ptr, bLength: i32, length: i32): i32 {
  let carry = 0;
  for (let i = 0; i < length; i++) {
    const other = i < bLength ? mem.readU16(b, i * 2) : 0;
    const next = mem.readU16(a, i * 2) + other + carry;
    mem.writeU16(a, i * 2, next & MASK);
    carry = next >>> LIMB_BITS;
  }
  return carry;
}
abi.c(addRaw);

/** Conditionally add zero-extended b into a, with enabled constrained to 0/1. */
export function addMaskedRaw(a: ptr, b: ptr, bLength: i32, enabled: i32, length: i32): void {
  const mask = (0 - enabled) & MASK;
  let carry = 0;
  for (let i = 0; i < length; i++) {
    const other = i < bLength ? mem.readU16(b, i * 2) : 0;
    const next = mem.readU16(a, i * 2) + (other & mask) + carry;
    mem.writeU16(a, i * 2, next & MASK);
    carry = next >>> LIMB_BITS;
  }
}
abi.c(addMaskedRaw);

/** Full schoolbook product. outputLength must be at least aLength+bLength+1. */
export function multiplyLongRaw(a: ptr, aLength: i32, b: ptr, bLength: i32,
  out: ptr, outputLength: i32): void {
  for (let i = 0; i < outputLength; i++) mem.writeU16(out, i * 2, 0);
  for (let i = 0; i < aLength; i++) {
    const left = mem.readU16(a, i * 2);
    let carry = 0;
    for (let j = 0; j < bLength; j++) {
      const offset = (i + j) * 2;
      const next = mem.readU16(out, offset) + left * mem.readU16(b, j * 2) + carry;
      mem.writeU16(out, offset, next & MASK);
      carry = next >>> LIMB_BITS;
    }
    for (let j = i + bLength; j < outputLength; j++) {
      const offset = j * 2;
      const next = mem.readU16(out, offset) + carry;
      mem.writeU16(out, offset, next & MASK);
      carry = next >>> LIMB_BITS;
    }
  }
}
abi.c(multiplyLongRaw);

/** result <- (2*result+bit) mod modulus; result < modulus; scratch = length u16. */
function doubleAddBitMod(result: ptr, modulus: ptr, bit: i32, scratch: ptr, length: i32): void {
  let carry = bit;
  for (let i = 0; i < length; i++) {
    const offset = i * 2;
    const next = mem.readU16(result, offset) * 2 + carry;
    mem.writeU16(result, offset, next & MASK);
    carry = next >>> LIMB_BITS;
  }
  let borrow = 0;
  for (let i = 0; i < length; i++) {
    const offset = i * 2;
    const difference = mem.readU16(result, offset) - mem.readU16(modulus, offset) - borrow;
    mem.writeU16(scratch, offset, difference & MASK);
    borrow = (difference >> 31) & 1;
  }
  const mask = (0 - (carry | (1 - borrow))) & MASK;
  for (let i = 0; i < length; i++) {
    const offset = i * 2;
    const original = mem.readU16(result, offset);
    const reduced = mem.readU16(scratch, offset);
    mem.writeU16(result, offset, (original & (MASK ^ mask)) | (reduced & mask));
  }
}

/** Reduce big-endian input bytes; scratch is length*2 bytes, disjoint from output. */
export function reduceBytesRaw(input: ptr, inputLength: i32, modulus: ptr,
  result: ptr, scratch: ptr, length: i32): void {
  for (let i = 0; i < length; i++) mem.writeU16(result, i * 2, 0);
  for (let i = 0; i < inputLength; i++) {
    const octet = mem.readU8(input, i);
    let bit = 7;
    while (true) {
      doubleAddBitMod(result, modulus, (octet >> bit) & 1, scratch, length);
      if (bit === 0) break;
      bit = bit - 1;
    }
  }
}
abi.c(reduceBytesRaw);

/** Reduce little-endian input limbs; scratch is length*2 bytes, disjoint from output. */
export function reduceLimbsRaw(input: ptr, inputLength: i32, modulus: ptr,
  result: ptr, scratch: ptr, length: i32): void {
  for (let i = 0; i < length; i++) mem.writeU16(result, i * 2, 0);
  for (let i: i32 = inputLength - 1; i >= 0; i--) {
    const limb = mem.readU16(input, i * 2);
    let bit = 15;
    while (true) {
      doubleAddBitMod(result, modulus, (limb >> bit) & 1, scratch, length);
      if (bit === 0) break;
      bit = bit - 1;
    }
  }
}
abi.c(reduceLimbsRaw);

/** Compute R^2 mod modulus, R=2^(16*length); modulus is odd and greater than 1. */
export function radixSquaredRaw(modulus: ptr, result: ptr, scratch: ptr, length: i32): void {
  for (let i = 0; i < length; i++) mem.writeU16(result, i * 2, 0);
  mem.writeU16(result, 0, 1);
  for (let i = 0; i < length * 32; i++) doubleAddBitMod(result, modulus, 0, scratch, length);
}
abi.c(radixSquaredRaw);

/** Emit modulus-2 as exactly length*2 big-endian exponent bytes. */
export function exponentMinusTwoRaw(modulus: ptr, out: ptr, length: i32): void {
  let borrow = 2;
  for (let i = 0; i < length; i++) {
    const difference = mem.readU16(modulus, i * 2) - borrow;
    const limb = difference & MASK;
    const offset = (length - 1 - i) * 2;
    mem.writeU8(out, offset, limb >>> 8);
    mem.writeU8(out, offset + 1, limb & 255);
    borrow = (difference >> 31) & 1;
  }
}
abi.c(exponentMinusTwoRaw);

/** Serialize the low byteLength bytes as big-endian; output owns the pending signature. */
export function limbsToBytesRaw(value: ptr, out: ptr, byteLength: i32): void {
  for (let i = 0; i < byteLength; i++) {
    const reverse = byteLength - 1 - i;
    const limb = mem.readU16(value, (reverse >> 1) * 2);
    mem.writeU8(out, i, (limb >> ((reverse & 1) * 8)) & 255);
  }
}
abi.c(limbsToBytesRaw);
