/** The file of the zone in the base of IANA that the system has: Linux with `tzdata`, macOS and iOS. */
import { foreign, type i32, type ptr } from "native:ffi";
import { __ntsc_string_data_address_native } from "native:ts";
import { __ntsc_intl_zone_clock } from "./zone-table.ts";

const __ntsc_intl_zone_load = foreign.lib("c").fn<(path: ptr, size: i32, from: i32, length: i32) => ptr>("ntsc_intl_zone_file");

export function __ntsc_intl_zone_rules(name: string): ((seconds: number) => number) | null {
  const path = "/usr/share/zoneinfo/" + name;
  return __ntsc_intl_zone_clock(__ntsc_intl_zone_load(__ntsc_string_data_address_native(path), path.byteLength, 0, 0));
}
