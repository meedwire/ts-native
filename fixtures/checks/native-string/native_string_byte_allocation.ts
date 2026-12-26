import { abi, type i32 } from "native:ffi";
import { __ntsc_string_from_code_unit_native, __ntsc_string_byte_length_native, __ntsc_string_byte_at_native } from "native:ts";

export function ntsc_string_byte_probe(code: i32): i32 {
  const text = __ntsc_string_from_code_unit_native(code);
  if (__ntsc_string_byte_length_native(text) !== 1) return -1;
  return __ntsc_string_byte_at_native(text, 0);
}
abi.c(ntsc_string_byte_probe);
