/** The first language of the list of the person, in the systems of Apple. CoreFoundation is found on the first use, and not linked. */
import { foreign, type i32, type ptr, type usize, type utf8 } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_intl_c_text } from "./c-text.ts";

const __ntsc_intl_libc = foreign.lib("c");
const __ntsc_intl_malloc = __ntsc_intl_libc.fn<(size: usize) => ptr>("malloc");
const __ntsc_intl_free = __ntsc_intl_libc.fn<(address: ptr) => void>("free");
const __ntsc_intl_dlopen = __ntsc_intl_libc.fn<(name: utf8, flags: i32) => ptr>("dlopen");
const __ntsc_intl_dlsym = __ntsc_intl_libc.fn<(library: ptr, name: utf8) => ptr>("dlsym");
const __ntsc_intl_languages = foreign.indirect<() => ptr>();
const __ntsc_intl_count = foreign.indirect<(list: ptr) => usize>();
const __ntsc_intl_item = foreign.indirect<(list: ptr, index: usize) => ptr>();
const __ntsc_intl_copy = foreign.indirect<(text: ptr, room: ptr, size: usize, encoding: usize) => i32>();
const __ntsc_intl_release = foreign.indirect<(object: ptr) => void>();
const __NTSC_INTL_UTF8 = 0x08000100;
const __NTSC_INTL_NAME = 96;

export function __ntsc_intl_apple_locale(): string {
  const library = __ntsc_intl_dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", 1);
  if (mem.addr(library) === 0) return "";
  const languages = __ntsc_intl_languages(__ntsc_intl_dlsym(library, "CFLocaleCopyPreferredLanguages"));
  if (mem.addr(languages) === 0) return "";
  const room = __ntsc_intl_malloc(__NTSC_INTL_NAME);
  let value = "";
  if (__ntsc_intl_count(__ntsc_intl_dlsym(library, "CFArrayGetCount"), languages) > 0) {
    const first = __ntsc_intl_item(__ntsc_intl_dlsym(library, "CFArrayGetValueAtIndex"), languages, 0);
    if (__ntsc_intl_copy(__ntsc_intl_dlsym(library, "CFStringGetCString"), first, room, __NTSC_INTL_NAME, __NTSC_INTL_UTF8) % 256 !== 0) value = __ntsc_intl_c_text(room, __NTSC_INTL_NAME);
  }
  __ntsc_intl_free(room);
  __ntsc_intl_release(__ntsc_intl_dlsym(library, "CFRelease"), languages);
  return value;
}
