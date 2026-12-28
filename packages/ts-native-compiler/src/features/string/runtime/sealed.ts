/** The end of a text written byte by byte in a room of `from_bytes`. */
import { foreign, type i32, type ptr } from "native:ffi";
import { __ntsc_string_byte_length_native, __ntsc_string_data_address_native, __ntsc_string_seal_native, __ntsc_string_slice_native } from "native:ts";
import "./points.ts";

const __ntsc_unicode_half = foreign.lib("c").fn<(address: ptr, bytes: i32) => i32>("ntsc_unicode_half");

/** The text, with its units counted. One that holds half of a pair is marked, or `+` would not join it: a cut of a marked text has the mark. */
export function __ntsc_unicode_sealed(room: string): string {
  const text = __ntsc_string_seal_native(room), bytes = __ntsc_string_byte_length_native(text);
  if (__ntsc_unicode_half(__ntsc_string_data_address_native(text), bytes) === 0) return text;
  // A second half does not join what comes after it.
  return __ntsc_string_slice_native("\udc00" + text, 3, 3 + bytes);
}
