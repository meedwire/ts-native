/** `string.normalize` with any form: NFKC, NFKD, or one that is only known at run time. */
import { __ntsc_string_data_address_native } from "native:ts";
import { __ntsc_unicode_table } from "./canonical.ts";
import { __ntsc_string_normalize_nfc, __ntsc_string_normalize_nfd, __ntsc_unicode_below, __ntsc_unicode_normal } from "./normalize.ts";
import { __NTSC_UNICODE_COMPAT } from "./unicode-compat.ts";

let __ntsc_unicode_compat_room = "";

export function __ntsc_string_normalize(value: string, form?: string): string {
  if (form === undefined || form === "NFC") return __ntsc_string_normalize_nfc(value);
  if (form === "NFD") return __ntsc_string_normalize_nfd(value);
  if (form !== "NFKC" && form !== "NFKD") throw new RangeError("The normalization form should be one of NFC, NFD, NFKC, NFKD.");
  if (__ntsc_unicode_below(value, 0x80)) return value;
  if (__ntsc_unicode_compat_room === "") __ntsc_unicode_compat_room = __ntsc_unicode_table(__NTSC_UNICODE_COMPAT, 112);
  return __ntsc_unicode_normal(value, form === "NFKC", __ntsc_string_data_address_native(__ntsc_unicode_compat_room));
}
