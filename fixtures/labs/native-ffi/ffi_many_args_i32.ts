import { foreign, type i32 } from "native:ffi";

const phase0 = foreign.lib("c");

const ffiSum9I32 = phase0.fn<(
  a: i32,
  b: i32,
  c: i32,
  d: i32,
  e: i32,
  f: i32,
  g: i32,
  h: i32,
  i: i32
) => i32>("ffi_sum9_i32");

export function runManyArgsI32(): i32 {
  return ffiSum9I32(1, 2, 3, 4, 5, 6, 7, 8, 9);
}
