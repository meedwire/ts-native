/** `hasOwnProperty` and `Object.hasOwn`, woven only when a source calls it: a plain object answers from its descriptor, without the list of its keys. */
import { foreign, type i32, type ptr } from "native:ffi";
import { __ntsc_mem_value_address_native, __ntsc_string_byte_length_native, __ntsc_string_data_address_native } from "native:ts";
import { __ntsc_object_has_own } from "./index.ts";
import "./own-key-raw.ts";

const __ntsc_own_key = foreign.lib("c").fn<(object: ptr, text: ptr, bytes: i32) => i32>("ntsc_own_key");

export function __ntsc_object_has_own_property(value: unknown, key: unknown): boolean {
  if (typeof key === "string" && typeof value === "object" && value !== null) {
    const found = __ntsc_own_key(__ntsc_mem_value_address_native(value), __ntsc_string_data_address_native(key), __ntsc_string_byte_length_native(key));
    if (found !== 0) return found === 1 && key in value;
  }
  return __ntsc_object_has_own(value, key);
}
