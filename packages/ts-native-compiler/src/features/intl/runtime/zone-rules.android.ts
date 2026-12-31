/** Android has the whole base of IANA in one file (`zone-base-raw.ts`): the one that the updates of the system bring, and the one that the device came with. */
import { foreign, type i32, type ptr } from "native:ffi";
import { __ntsc_string_data_address_native } from "native:ts";
import { __ntsc_intl_zone_clock } from "./zone-table.ts";
import "./zone-base-raw.ts";

const __ntsc_intl_zone_of_base = foreign.lib("c").fn<(path: ptr, pathSize: i32, name: ptr, size: i32) => ptr>("ntsc_intl_zone_of_base");
const __NTSC_INTL_BASES = ["/apex/com.android.tzdata/etc/tz/tzdata", "/system/usr/share/zoneinfo/tzdata"];

export function __ntsc_intl_zone_rules(name: string): ((seconds: number) => number) | null {
  for (const path of __NTSC_INTL_BASES) {
    const file = __ntsc_intl_zone_of_base(__ntsc_string_data_address_native(path), path.byteLength, __ntsc_string_data_address_native(name), name.byteLength);
    if (file !== 0) return __ntsc_intl_zone_clock(file);
  }
  return null;
}
