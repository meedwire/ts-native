import { abi, type i32, type f64, type f32 } from "native:ffi";

/** Host canary exercises heap allocation and arithmetic through the C ABI. */
function ntsc_ios_probe(value: i32): i32 {
  const box = { value: value + 7 };
  return box.value;
}
abi.c(ntsc_ios_probe);

function ntsc_ios_mixed(value: i32, fraction: f64): f64 {
  return value + fraction;
}
abi.c(ntsc_ios_mixed);

function ntsc_ios_float(value: f32): f32 {
  return value + 0.5;
}
abi.c(ntsc_ios_float);
