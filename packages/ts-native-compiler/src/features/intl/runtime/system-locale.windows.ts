/** The language of the formats in Windows, which its settings have. */
import { foreign, type i32, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_string_from_code_unit_native } from "native:ts";

const __ntsc_intl_malloc = foreign.lib("c").fn<(size: usize) => ptr>("malloc");
const __ntsc_intl_free = foreign.lib("c").fn<(address: ptr) => void>("free");
const __ntsc_intl_user_locale = foreign.lib("kernel32").fn<(name: ptr, size: i32) => i32>("GetUserDefaultLocaleName");
/** LOCALE_NAME_MAX_LENGTH, in letters of two bytes, with the zero at the end. */
const __NTSC_INTL_LETTERS = 85;

export function __ntsc_intl_system_locale(): string {
  const room = __ntsc_intl_malloc(__NTSC_INTL_LETTERS * 2), count = __ntsc_intl_user_locale(room, __NTSC_INTL_LETTERS);
  let value = "";
  for (let index = 0; index < count - 1; index++) value += __ntsc_string_from_code_unit_native(mem.readU16(room, index * 2));
  __ntsc_intl_free(room);
  return value;
}
