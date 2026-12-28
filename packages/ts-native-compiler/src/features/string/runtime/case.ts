/**
 * `toLowerCase` and `toUpperCase`, with the whole of Unicode: a letter that becomes two or three, one that takes another number of bytes, and the sigma that
 * ends a word. ASCII text has its own way, which does not look at the tables.
 */
import { foreign, type i32, type ptr } from "native:ffi";
import {
  __ntsc_string_byte_at_native, __ntsc_string_byte_length_native, __ntsc_string_data_address_native, __ntsc_string_from_bytes_native, __ntsc_string_length_native,
  __ntsc_string_seal_native, __ntsc_string_slice_native,
} from "native:ts";
import "./case-raw.ts";
import { __ntsc_string_nullish_receiver } from "./index.ts";
import { __ntsc_unicode_sealed } from "./sealed.ts";
import { __NTSC_CASE_LOWER, __NTSC_CASE_MORE, __NTSC_CASE_SIGMA, __NTSC_CASE_UPPER } from "./unicode-case.ts";

const __ntsc_case_c = foreign.lib("c");
const __ntsc_case_same = __ntsc_case_c.fn<(address: ptr, bytes: i32, first: i32) => i32>("ntsc_case_same");
const __ntsc_case_ascii = __ntsc_case_c.fn<(address: ptr, bytes: i32, first: i32, out: ptr) => void>("ntsc_case_ascii");
const __ntsc_case_map = __ntsc_case_c.fn<(start: ptr, bytes: i32, out: ptr, limit: i32, table: ptr, runs: i32, more: ptr, sigma: ptr) => i32>("ntsc_case_map");

function __ntsc_case_in_ascii(value: string, first: number): string {
  const bytes = __ntsc_string_byte_length_native(value), out = __ntsc_string_from_bytes_native(0, bytes);
  __ntsc_case_ascii(__ntsc_string_data_address_native(value), bytes, first, __ntsc_string_data_address_native(out));
  return out;
}

/** Writes the text in the other case in `out`, and gives how many bytes it takes. With the address of `__NTSC_CASE_SIGMA`, the lower case. */
function __ntsc_case_write(value: string, out: string, table: string, sigma: number): number {
  return __ntsc_case_map(__ntsc_string_data_address_native(value), __ntsc_string_byte_length_native(value), __ntsc_string_data_address_native(out),
    __ntsc_string_byte_length_native(out), __ntsc_string_data_address_native(table), __ntsc_string_byte_length_native(table) / 9,
    __ntsc_string_data_address_native(__NTSC_CASE_MORE), sigma);
}

/** Most texts take as many bytes in the two cases, and are written over a copy; the others are written again, in a room of their size. */
function __ntsc_case_mapped(value: string, table: string, sigma: number): string {
  const bytes = __ntsc_string_byte_length_native(value), copy = __ntsc_string_slice_native(value, 0, bytes);
  const size = __ntsc_case_write(value, copy, table, sigma);
  if (size === bytes) return __ntsc_string_seal_native(copy);
  const room = __ntsc_string_from_bytes_native(0, size);
  __ntsc_case_write(value, room, table, sigma);
  return __ntsc_unicode_sealed(room);
}

/** How far a text is read here before the loop on machine words: a call costs more than a few letters. */
const __NTSC_CASE_SHORT = 16;

/** Whether the text stays as it is. `first` is the first of the 26 letters that change. */
function __ntsc_case_same_text(value: string, first: number): boolean {
  const bytes = __ntsc_string_byte_length_native(value), short = bytes < __NTSC_CASE_SHORT ? bytes : __NTSC_CASE_SHORT;
  let at = 0;
  while (at < short) {
    const code = __ntsc_string_byte_at_native(value, at);
    if (code >= 0x80 || (code >= first && code < first + 26)) return false;
    at = at + 1;
  }
  return short === bytes || __ntsc_case_same(__ntsc_string_data_address_native(value), bytes, first) === bytes;
}

export function __ntsc_string_to_lower_case_api(value: string): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "toLowerCase");
  if (__ntsc_case_same_text(value, 65)) return value;
  if (__ntsc_string_length_native(value) === __ntsc_string_byte_length_native(value)) return __ntsc_case_in_ascii(value, 65);
  return __ntsc_case_mapped(value, __NTSC_CASE_LOWER, __ntsc_string_data_address_native(__NTSC_CASE_SIGMA));
}

export function __ntsc_string_to_upper_case_api(value: string): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "toUpperCase");
  if (__ntsc_case_same_text(value, 97)) return value;
  if (__ntsc_string_length_native(value) === __ntsc_string_byte_length_native(value)) return __ntsc_case_in_ascii(value, 97);
  return __ntsc_case_mapped(value, __NTSC_CASE_UPPER, 0);
}
