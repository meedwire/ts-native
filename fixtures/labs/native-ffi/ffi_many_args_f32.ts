import { foreign, type f32 } from "native:ffi";

const phase0 = foreign.lib("c");

const ffiSum9F32Scaled = phase0.fn<(
  a: f32,
  b: f32,
  c: f32,
  d: f32,
  e: f32,
  f: f32,
  g: f32,
  h: f32,
  i: f32
) => f32>("ffi_sum9_f32_scaled");

export function runManyArgsF32(): f32 {
  return ffiSum9F32Scaled(1, 2, 3, 4, 5, 6, 7, 8, 9);
}
