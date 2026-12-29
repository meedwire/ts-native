/** `codePointAt` and `isWellFormed`, woven only when a source calls one of them: a text in a woven module stays in the binary even when its function does not. */
import { foreign, type i32, type ptr } from "native:ffi";
import { __ntsc_string_byte_at_native, __ntsc_string_byte_length_native, __ntsc_string_data_address_native, __ntsc_string_length_native } from "native:ts";
import "./code-points-raw.ts";
import { __ntsc_string_char_code_at_api, __ntsc_string_nullish_receiver } from "./index.ts";

const __ntsc_string_half = foreign.lib("c").fn<(address: ptr, bytes: i32) => i32>("ntsc_string_half");

/** Undefined outside the text; half of a pair, alone or asked from its second half, is its own. */
export function __ntsc_string_code_point_at_api(value: string, index?: number): number | undefined {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "codePointAt");
  const at = index === undefined || index !== index ? 0 : index < 0 ? Math.ceil(index) : Math.floor(index);
  const first = __ntsc_string_char_code_at_api(value, at);
  if (first !== first) return undefined;
  if (first < 0xd800 || first > 0xdbff) return first;
  const second = __ntsc_string_char_code_at_api(value, at + 1);
  return second >= 0xdc00 && second <= 0xdfff ? (first - 0xd7c0) * 1024 + second - 0xdc00 : first;
}

/** No half of a surrogate pair without the other. One alone is three bytes, ED and one from A0 on; two together were already joined. */
export function __ntsc_string_is_well_formed_api(value: string): boolean {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "isWellFormed");
  const size = __ntsc_string_byte_length_native(value);
  return size === __ntsc_string_length_native(value) || __ntsc_string_half(__ntsc_string_data_address_native(value), size) === 0;
}
