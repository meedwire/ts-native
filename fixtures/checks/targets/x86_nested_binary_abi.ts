import 'native:string';
import { abi, type i32 } from "native:ffi";

function rotate(value: number, shift: number): number {
  return ((value << shift) | (value >>> (32 - shift))) | 0;
}

export function ntsc_nested_rotate(value: i32, shift: i32): i32 {
  return rotate(value, shift);
}
abi.c(ntsc_nested_rotate);

/** Dynamic lookups must compare the requested key rather than overwrite strcmp's result. */
export function ntsc_property_probe(which: i32): i32 {
  const record = { first: 11, second: 22, third: 33 };
  const key = which === 0 ? "second" : "third";
  return record[key];
}
abi.c(ntsc_property_probe);

/** Prefix helpers evaluate charCodeAt(value, from + index), retaining the computed index. */
export function ntsc_string_index_probe(index: i32): i32 {
  const value = "app.totp.v1.compiler-test.rn-windows.authentication";
  if (!value.startsWith("app.totp.v1.")) return -1;
  if (value.startsWith("ax")) return -2;
  if (value.indexOf(".", 12) !== 25) return -3;
  return value.charCodeAt(index + 1);
}
abi.c(ntsc_string_index_probe);
