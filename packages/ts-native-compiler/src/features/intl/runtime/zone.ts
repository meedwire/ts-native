/**
 * The clock of a zone by its name in the base of IANA (`America/Sao_Paulo`), or by its distance to UTC (`-03:00`). The rules are the ones of the system,
 * read when the program first names the zone (`zone-rules*.ts`), and nothing of them is in the binary. A name that the system does not have throws.
 */
import { foreign, type i32, type ptr } from "native:ffi";
import { localOffsetSeconds } from "native:time";
import { __ntsc_string_data_address_native } from "native:ts";
import { __ntsc_intl_zone_rules } from "./zone-rules.ts";
import "./zone-raw.ts";

type __NtscIntlOffset = (seconds: number) => number;

const __ntsc_intl_zone_kind = foreign.lib("c").fn<(name: ptr, size: i32) => i32>("ntsc_intl_zone_named");
/** What `ntsc_intl_zone_named` says of `Area/City`; under it is a distance. */
const __NTSC_INTL_ZONE_NAMED = 100000;

/** A program names few zones, and each one stays. */
const __ntsc_intl_zone_names: string[] = [];
const __ntsc_intl_zone_offsets: __NtscIntlOffset[] = [];

const __ntsc_intl_zone_local = (seconds: number): number => localOffsetSeconds(seconds * 1000);

export function __ntsc_intl_zone(name: string | undefined): __NtscIntlOffset {
  if (name === undefined) return __ntsc_intl_zone_local;
  for (let index = 0; index < __ntsc_intl_zone_names.length; index++) if (__ntsc_intl_zone_names[index] === name) return __ntsc_intl_zone_offsets[index]!;
  const kind = name === "UTC" || name === "GMT" || name === "Etc/UTC" || name === "Etc/GMT" ? 0 : __ntsc_intl_zone_kind(__ntsc_string_data_address_native(name), name.byteLength);
  const offset = kind < __NTSC_INTL_ZONE_NAMED ? (): number => kind : kind === __NTSC_INTL_ZONE_NAMED ? __ntsc_intl_zone_rules(name) : null;
  if (offset === null) throw new RangeError("Invalid time zone specified: " + name);
  __ntsc_intl_zone_names.push(name);
  __ntsc_intl_zone_offsets.push(offset);
  return offset;
}
