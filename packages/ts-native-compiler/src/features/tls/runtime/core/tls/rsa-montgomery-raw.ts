/** Raw-word RSA limb arithmetic. All buffers are borrowed and owned by the caller. */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
"use raw";

const LIMB_BITS = 16;
const BASE = 65536;
const MASK = 65535;

/** CIOS product over `length` little-endian u16 limbs.
 * `workspace` contains `length + 2` work limbs then `length` reduced limbs.
 * Intermediate arithmetic stays in [-65536, 2^32-1], where the expressions
 * have the same result under ordinary TypeScript numbers and raw machine words.
 */
function montgomeryCore(a: ptr, b: ptr, modulus: ptr, output: ptr,
  workspace: ptr, length: i32): void {
  const low = mem.readU16(modulus, 0);
  let inverse = 1;
  for (let step = 0; step < 4; step++) {
    inverse = (inverse * (2 - low * inverse)) & MASK;
  }
  const factor = (BASE - inverse) & MASK;
  const reducedOffset = (length + 2) * 2;
  for (let i = 0; i < length + 2; i++) mem.writeU16(workspace, i * 2, 0);

  for (let i = 0; i < length; i++) {
    const right = mem.readU16(b, i * 2);
    let carry = 0;
    for (let j = 0; j < length; j++) {
      const offset = j * 2;
      const next = mem.readU16(workspace, offset) + mem.readU16(a, offset) * right + carry;
      mem.writeU16(workspace, offset, next & MASK);
      carry = next >>> LIMB_BITS;
    }
    let next = mem.readU16(workspace, length * 2) + carry;
    mem.writeU16(workspace, length * 2, next & MASK);
    mem.writeU16(workspace, (length + 1) * 2,
      mem.readU16(workspace, (length + 1) * 2) + (next >>> LIMB_BITS));

    const multiplier = (mem.readU16(workspace, 0) * factor) & MASK;
    carry = 0;
    for (let j = 0; j < length; j++) {
      const offset = j * 2;
      next = mem.readU16(workspace, offset) + multiplier * mem.readU16(modulus, offset) + carry;
      mem.writeU16(workspace, offset, next & MASK);
      carry = next >>> LIMB_BITS;
    }
    next = mem.readU16(workspace, length * 2) + carry;
    mem.writeU16(workspace, length * 2, next & MASK);
    mem.writeU16(workspace, (length + 1) * 2,
      mem.readU16(workspace, (length + 1) * 2) + (next >>> LIMB_BITS));
    for (let j = 0; j <= length; j++) {
      mem.writeU16(workspace, j * 2, mem.readU16(workspace, (j + 1) * 2));
    }
    mem.writeU16(workspace, (length + 1) * 2, 0);
  }

  let borrow = 0;
  for (let i = 0; i < length; i++) {
    const difference = mem.readU16(workspace, i * 2) - mem.readU16(modulus, i * 2) - borrow;
    mem.writeU16(workspace, reducedOffset + i * 2, difference & MASK);
    borrow = (difference >> 31) & 1;
  }
  const high = mem.readU16(workspace, length * 2);
  const highBit = ((high | (0 - high)) >> 31) & 1;
  const select = highBit | (1 - borrow);
  const selectMask = (0 - select) & MASK;
  for (let i = 0; i < length; i++) {
    const original = mem.readU16(workspace, i * 2);
    const reduced = mem.readU16(workspace, reducedOffset + i * 2);
    mem.writeU16(output, i * 2,
      (original & (MASK ^ selectMask)) | (reduced & selectMask));
  }
}

/** Standalone product for CRT multiplication and key validation. */
export function montgomeryRaw(a: ptr, b: ptr, modulus: ptr, output: ptr,
  workspace: ptr, length: i32): void {
  montgomeryCore(a, b, modulus, output, workspace, length);
}
abi.c(montgomeryRaw);

/** Fixed-work exponentiation with a 4-bit window: per exponent nibble, four
 * squarings and one product by a table entry that is selected by mask, reading
 * all sixteen entries, so neither the work nor the memory touched depends on
 * the exponent. Arena layout: table of base^0..base^15 in Montgomery form
 * (16 fields), result, selected, one (length*2 bytes each), then the CIOS
 * workspace (length*4+4 bytes): total length*42+4 bytes.
 */
export function modPowRaw(base: ptr, exponent: ptr, exponentLength: i32,
  modulus: ptr, radixSquared: ptr, output: ptr, arena: ptr, length: i32): void {
  const fieldBytes = length * 2;
  const table = arena;
  const result = arena + fieldBytes * 16;
  const selected = arena + fieldBytes * 17;
  const one = arena + fieldBytes * 18;
  const workspace = arena + fieldBytes * 19;
  for (let i = 0; i < length; i++) mem.writeU16(one, i * 2, 0);
  mem.writeU16(one, 0, 1);
  montgomeryCore(one, radixSquared, modulus, table, workspace, length);
  montgomeryCore(base, radixSquared, modulus, table + fieldBytes, workspace, length);
  for (let entry = 2; entry < 16; entry++) {
    montgomeryCore(table + (entry - 1) * fieldBytes, table + fieldBytes, modulus,
      table + entry * fieldBytes, workspace, length);
  }
  for (let i = 0; i < length; i++) mem.writeU16(result, i * 2, mem.readU16(table, i * 2));
  for (let i = 0; i < exponentLength; i++) {
    const octet = mem.readU8(exponent, i);
    for (let half = 0; half < 2; half++) {
      const nibble = (octet >> (4 - half * 4)) & 15;
      for (let square = 0; square < 4; square++) {
        montgomeryCore(result, result, modulus, result, workspace, length);
      }
      for (let j = 0; j < length; j++) mem.writeU16(selected, j * 2, 0);
      for (let entry = 0; entry < 16; entry++) {
        // (entry ^ nibble) - 1 is negative only when they are equal.
        const selectMask = (0 - ((((entry ^ nibble) - 1) >> 31) & 1)) & MASK;
        const row = table + entry * fieldBytes;
        for (let j = 0; j < length; j++) {
          const offset = j * 2;
          mem.writeU16(selected, offset, mem.readU16(selected, offset) | (mem.readU16(row, offset) & selectMask));
        }
      }
      montgomeryCore(result, selected, modulus, result, workspace, length);
    }
  }
  montgomeryCore(result, one, modulus, output, workspace, length);
}
abi.c(modPowRaw);
