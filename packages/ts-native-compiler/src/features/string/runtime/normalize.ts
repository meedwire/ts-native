/**
 * `string.normalize` in NFC and NFD. The two compatibility forms and a form known only at run time are in `normalize-compat.ts`, which brings one
 * more table: a program that writes `normalize("NFD")` does not carry it.
 */
import { foreign, type i32, type ptr } from "native:ffi";
import { __ntsc_string_byte_length_native, __ntsc_string_data_address_native } from "native:ts";
import { __ntsc_unicode_canonical, __ntsc_unicode_decompose, __ntsc_unicode_items, __ntsc_unicode_items_done, __ntsc_unicode_room } from "./canonical.ts";
import "./normalize-raw.ts";
import { __ntsc_unicode_sealed } from "./sealed.ts";
import { __NTSC_UNICODE_APART } from "./unicode-canonical.ts";

const __ntsc_unicode_c_normal = foreign.lib("c");
const __ntsc_unicode_make_pairs = __ntsc_unicode_c_normal.fn<(packed: ptr, places: ptr, canonical: ptr) => void>("ntsc_unicode_make_pairs");
const __ntsc_unicode_compose = __ntsc_unicode_c_normal.fn<(items: ptr, count: i32, canonical: ptr, places: ptr) => i32>("ntsc_unicode_compose");
const __ntsc_unicode_bytes = __ntsc_unicode_c_normal.fn<(items: ptr, count: i32) => i32>("ntsc_unicode_bytes");
const __ntsc_unicode_spell = __ntsc_unicode_c_normal.fn<(items: ptr, count: i32, out: ptr) => void>("ntsc_unicode_spell");
const __ntsc_unicode_bytes_below = __ntsc_unicode_c_normal.fn<(address: ptr, bytes: i32, limit: i32) => i32>("ntsc_unicode_below");

/** The pairs that go together, by the place their code points give. */
let __ntsc_unicode_pairs = "";

/** Whether every byte is below `limit`: then the text is already in the form, and it is the same text. */
export function __ntsc_unicode_below(value: string, limit: number): boolean {
  return __ntsc_unicode_bytes_below(__ntsc_string_data_address_native(value), __ntsc_string_byte_length_native(value), limit) === 1;
}

/** The text in NFD or, with `compose`, in NFC; with the address of the `compat` table, in NFKD or NFKC. */
export function __ntsc_unicode_normal(value: string, compose: boolean, compat: number): string {
  let count = __ntsc_unicode_decompose(value, 0, compat, 0);
  const canonical = __ntsc_unicode_canonical(), items = __ntsc_unicode_items();
  if (compose) {
    if (__ntsc_unicode_pairs === "") {
      const room = __ntsc_unicode_room(4096);
      __ntsc_unicode_make_pairs(__ntsc_string_data_address_native(__NTSC_UNICODE_APART), __ntsc_string_data_address_native(room), canonical);
      __ntsc_unicode_pairs = room;
    }
    count = __ntsc_unicode_compose(items, count, canonical, __ntsc_string_data_address_native(__ntsc_unicode_pairs));
  }
  const out = __ntsc_unicode_room(__ntsc_unicode_bytes(items, count));
  __ntsc_unicode_spell(items, count, __ntsc_string_data_address_native(out));
  __ntsc_unicode_items_done();
  return __ntsc_unicode_sealed(out);
}

/** NFC: up to U+02FF (first byte 0xCB) there is nothing to put together. */
export function __ntsc_string_normalize_nfc(value: string): string {
  return __ntsc_unicode_below(value, 0xcc) ? value : __ntsc_unicode_normal(value, true, 0);
}

/** NFD: up to U+00BF (first byte 0xC2) there is nothing to split. */
export function __ntsc_string_normalize_nfd(value: string): string {
  return __ntsc_unicode_below(value, 0xc3) ? value : __ntsc_unicode_normal(value, false, 0);
}
