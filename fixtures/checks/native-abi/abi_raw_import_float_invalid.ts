import { abi, type f64 } from "native:ffi";
"use raw";

export function rawFloat(value: f64): f64 {
  return value;
}
abi.c(rawFloat);
