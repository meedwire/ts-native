import { foreign, type f64, type i32 } from "native:ffi";

const phase0 = foreign.lib("c");

const ffiMixGpFpAbi = phase0.fn<(
  a: i32,
  b: f64,
  c: i32,
  d: f64,
  e: i32,
  f: f64,
  g: i32,
  h: f64,
  i: i32,
  j: f64
) => f64>("ffi_mix_gp_fp_abi");

export function runManyArgsMixed(): f64 {
  return ffiMixGpFpAbi(1, 2, 3, 4, 5, 6, 7, 8, 9, 10);
}
