/**
 * Windows has the base of IANA inside its own ICU (`icu.dll`, from Windows 10 1903 on), and only there. It is found on the first use: in an older system no
 * name of a zone is known.
 */
import { foreign, type f64, type i32, type ptr, type usize, type utf8 } from "native:ffi";
import { mem } from "native:mem";

const __ntsc_intl_windows = foreign.lib("kernel32");
const __ntsc_intl_library = __ntsc_intl_windows.fn<(name: utf8) => ptr>("LoadLibraryA");
const __ntsc_intl_function = __ntsc_intl_windows.fn<(library: ptr, name: utf8) => ptr>("GetProcAddress");
const __ntsc_intl_zone_room = foreign.lib("c").fn<(size: usize) => ptr>("malloc");
const __ntsc_intl_canonical = foreign.indirect<(name: ptr, size: i32, to: ptr, room: i32, isSystem: ptr, status: ptr) => i32>();
const __ntsc_intl_calendar = foreign.indirect<(zone: ptr, size: i32, locale: ptr, kind: i32, status: ptr) => ptr>();
const __ntsc_intl_calendar_set = foreign.indirect<(calendar: ptr, ms: f64, status: ptr) => void>();
const __ntsc_intl_calendar_get = foreign.indirect<(calendar: ptr, field: i32, status: ptr) => i32>();
/** UCAL_ZONE_OFFSET and UCAL_DST_OFFSET, in milliseconds. */
const __NTSC_INTL_ZONE_OFFSET = 15;
const __NTSC_INTL_SUMMER_OFFSET = 16;
const __NTSC_INTL_LETTERS = 128;

export function __ntsc_intl_zone_rules(name: string): ((seconds: number) => number) | null {
  const library = __ntsc_intl_library("icu.dll");
  if (mem.addr(library) === 0) return null;
  // The name in letters of two bytes, the answer, and two words of 32 bits: whether the zone is of the system, and what went wrong.
  const room = __ntsc_intl_zone_room(__NTSC_INTL_LETTERS * 4 + 8), size = name.byteLength;
  const answer = room + __NTSC_INTL_LETTERS * 2, isSystem = room + __NTSC_INTL_LETTERS * 4, status = isSystem + 4;
  for (let at = 0; at <= size; at++) mem.writeU16(room, at * 2, at < size ? name.byteAt(at) : 0);
  mem.writeU32(isSystem, 0, 0);
  mem.writeU32(status, 0, 0);
  __ntsc_intl_canonical(__ntsc_intl_function(library, "ucal_getCanonicalTimeZoneID"), room, size, answer, __NTSC_INTL_LETTERS, isSystem, status);
  // A failure is a number over 0; a warning is under it.
  if (mem.readU32(status, 0) - 1 < 2147483647 && mem.readU32(status, 0) !== 0 || mem.readU8(isSystem, 0) === 0) return null;
  mem.writeU32(status, 0, 0);
  const calendar = __ntsc_intl_calendar(__ntsc_intl_function(library, "ucal_open"), room, size, 0, 1, status);
  if (mem.addr(calendar) === 0) return null;
  const set = __ntsc_intl_function(library, "ucal_setMillis"), get = __ntsc_intl_function(library, "ucal_get");
  return (seconds: number): number => {
    mem.writeU32(status, 0, 0);
    __ntsc_intl_calendar_set(set, calendar, seconds * 1000, status);
    return (__ntsc_intl_calendar_get(get, calendar, __NTSC_INTL_ZONE_OFFSET, status) + __ntsc_intl_calendar_get(get, calendar, __NTSC_INTL_SUMMER_OFFSET, status)) / 1000;
  };
}
