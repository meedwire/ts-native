import { abi, type i32 } from "native:ffi";

"use raw";

export function compoundArithmeticRaw(start: i32, step: i32): i32 {
  let bits: i32 = start;
  bits += step;
  bits -= 1;
  bits *= 2;
  bits /= 2;
  return bits;
}
abi.c(compoundArithmeticRaw);
