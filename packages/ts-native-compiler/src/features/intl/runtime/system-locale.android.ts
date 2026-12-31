/** The language of the system in Android, from its properties: the one that the person chose, else the one that the device came with. */
import { foreign, type i32, type ptr, type usize, type utf8 } from "native:ffi";
import { __ntsc_intl_c_text } from "./c-text.ts";

const __ntsc_intl_libc = foreign.lib("c");
const __ntsc_intl_malloc = __ntsc_intl_libc.fn<(size: usize) => ptr>("malloc");
const __ntsc_intl_free = __ntsc_intl_libc.fn<(address: ptr) => void>("free");
const __ntsc_intl_property = __ntsc_intl_libc.fn<(name: utf8, value: ptr) => i32>("__system_property_get");
/** PROP_VALUE_MAX */
const __NTSC_INTL_PROPERTY = 92;

export function __ntsc_intl_system_locale(): string {
  const room = __ntsc_intl_malloc(__NTSC_INTL_PROPERTY);
  let value = __ntsc_intl_property("persist.sys.locale", room) > 0 ? __ntsc_intl_c_text(room, __NTSC_INTL_PROPERTY) : "";
  if (value === "" && __ntsc_intl_property("ro.product.locale", room) > 0) value = __ntsc_intl_c_text(room, __NTSC_INTL_PROPERTY);
  __ntsc_intl_free(room);
  return value;
}
