import { foreign, type i32, type ptr } from "native:ffi";
import "./zone-raw.ts";

const __ntsc_intl_zone_c = foreign.lib("c");
const __ntsc_intl_zone_open = __ntsc_intl_zone_c.fn<(file: ptr) => ptr>("ntsc_intl_zone_table");
const __ntsc_intl_zone_offset = __ntsc_intl_zone_c.fn<(table: ptr, days: i32, clock: i32) => i32>("ntsc_intl_zone_offset");

/** The clock of the zone whose file is at `file`, or null when there is none. */
export function __ntsc_intl_zone_clock(file: ptr): ((seconds: number) => number) | null {
  const table = __ntsc_intl_zone_open(file);
  if (table === 0) return null;
  return (seconds: number): number => {
    const days = Math.floor(seconds / 86400);
    return __ntsc_intl_zone_offset(table, days, seconds - days * 86400);
  };
}
