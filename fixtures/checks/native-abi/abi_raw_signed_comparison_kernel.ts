/** Signed i32/isize order and legacy unsigned raw-pointer order. */
import { abi, type i32, type isize, type ptr } from "native:ffi";
import { mem } from "native:mem";
"use raw";

export function descendingInferred(input: ptr, length: i32): i32 {
  let last: i32 = 0;
  for (let i = length - 1; i >= 0; i--) last = mem.readU8(input, i);
  return last;
}
abi.c(descendingInferred);

export function descendingAnnotated(input: ptr, length: i32): i32 {
  let last: i32 = 0;
  for (let i: i32 = length - 1; i >= 0; i = i - 1) last = mem.readU8(input, i);
  return last;
}
abi.c(descendingAnnotated);

export function signedLess(a: i32, b: i32): i32 { return a < b ? 1 : 0; }
abi.c(signedLess);

export function signedIsizeLess(a: isize, b: isize): i32 { return a < b ? 1 : 0; }
abi.c(signedIsizeLess);

export function pointerLess(a: ptr, b: ptr): i32 { return a < b ? 1 : 0; }
abi.c(pointerLess);

/** Unannotated raw number keeps the established unsigned word contract. */
export function legacyLess(a: number, b: number): i32 { return a < b ? 1 : 0; }
abi.c(legacyLess);

/** A pointer operand wins over an i32 operand, preserving address order. */
export function mixedLess(a: i32, b: ptr): i32 { return a < b ? 1 : 0; }
abi.c(mixedLess);

/** This address range is above the ARM32 signed boundary, but below 2^32. */
export function pointerHighOrder(): i32 {
  const high: ptr = 0xf0000000;
  const low: ptr = 0x10000000;
  return high > low ? 1 : 0;
}
abi.c(pointerHighOrder);
