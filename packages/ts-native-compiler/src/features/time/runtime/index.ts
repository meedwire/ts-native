import {
  __ntsc_time_get_part_native,
  __ntsc_time_get_timezone_offset_native,
  __ntsc_time_local_from_parts_native,
  __ntsc_time_nan_native,
  __ntsc_time_now_native,
  __ntsc_time_parse_native,
  __ntsc_time_to_date_string_native,
  __ntsc_time_to_iso_native,
  __ntsc_time_to_local_string_native,
  __ntsc_time_to_locale_date_string_native,
  __ntsc_time_to_locale_string_native,
  __ntsc_time_to_locale_time_string_native,
  __ntsc_time_to_time_string_native,
  __ntsc_time_to_utc_string_native,
  __ntsc_time_utc_from_parts_native,
} from "native:ts";

export function nowMs(): number {
  return __ntsc_time_now_native();
}

export function parse(text: unknown): number {
  return __ntsc_time_parse_native(text);
}

export function fromPartsUTC(
  year: number,
  month: number,
  day: number,
  hours: number,
  minutes: number,
  seconds: number,
  milliseconds: number,
): number {
  return __ntsc_time_utc_from_parts_native(
    year,
    month,
    day,
    hours,
    minutes,
    seconds,
    milliseconds,
  );
}

export function fromPartsLocal(
  year: number,
  month: number,
  day: number,
  hours: number,
  minutes: number,
  seconds: number,
  milliseconds: number,
): number {
  return __ntsc_time_local_from_parts_native(
    year,
    month,
    day,
    hours,
    minutes,
    seconds,
    milliseconds,
  );
}

export function getPartUTC(ms: number, part: number): number {
  return __ntsc_time_get_part_native(ms, part, 1);
}

export function getPartLocal(ms: number, part: number): number {
  return __ntsc_time_get_part_native(ms, part, 0);
}

/** Offset of the local zone, in seconds east of UTC, at the instant `ms`. */
export function localOffsetSeconds(ms: number): number {
  return __ntsc_time_get_timezone_offset_native(ms);
}

/** Offset of the local zone in whole minutes west of UTC (Date#getTimezoneOffset). */
export function timezoneOffset(ms: number): number {
  const seconds = __ntsc_time_get_timezone_offset_native(ms);
  if (seconds !== seconds) return seconds;
  const minutes = -seconds / 60;
  return minutes - (minutes % 1);
}

export function formatIso(ms: number): string {
  return __ntsc_time_to_iso_native(ms);
}

export function formatUtc(ms: number): string {
  return __ntsc_time_to_utc_string_native(ms);
}

export function formatLocal(ms: number): string {
  return __ntsc_time_to_local_string_native(ms);
}

export function formatDate(ms: number): string {
  return __ntsc_time_to_date_string_native(ms);
}

export function formatTime(ms: number): string {
  return __ntsc_time_to_time_string_native(ms);
}

export function formatLocale(ms: number): string {
  return __ntsc_time_to_locale_string_native(ms);
}

export function formatLocaleDate(ms: number): string {
  return __ntsc_time_to_locale_date_string_native(ms);
}

export function formatLocaleTime(ms: number): string {
  return __ntsc_time_to_locale_time_string_native(ms);
}

export function nan(): number {
  return __ntsc_time_nan_native();
}
