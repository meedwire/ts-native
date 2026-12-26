import { foreign, type f32, type i32 } from "native:ffi";

const libc = foreign.lib("c");

const sum9I32 = libc.fn<(
  a: i32,
  b: i32,
  c: i32,
  d: i32,
  e: i32,
  f: i32,
  g: i32,
  h: i32,
  i: i32
) => i32>("ntsc_ffi_probe_sum9_i32");

const sum9F32 = libc.fn<(
  a: f32,
  b: f32,
  c: f32,
  d: f32,
  e: f32,
  f: f32,
  g: f32,
  h: f32,
  i: f32
) => f32>("ntsc_ffi_probe_sum9_f32");

export function triggerManyI32(): i32 {
  return sum9I32(1, 2, 3, 4, 5, 6, 7, 8, 9);
}

export function triggerManyF32(): f32 {
  return sum9F32(1, 2, 3, 4, 5, 6, 7, 8, 9);
}
