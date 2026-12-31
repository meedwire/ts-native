/** What is only known when the program runs: a value that is a `Date` or a number, and `format` of a `DateTimeFormat` read as a function. */
import type { Date } from "native:date";
import { __ntsc_date_get_time } from "../../date/runtime/index.ts";
import { __ntsc_intl_date_format, type __NtscIntlDate } from "./date.ts";

export function __ntsc_intl_instant(value: Date | number | undefined): number | undefined {
  return value === undefined || typeof value === "number" ? value : __ntsc_date_get_time(value);
}

/** `format.format` read as a function (`days.map(short.format)`), always the same one, as in JavaScript. */
export function __ntsc_intl_date_bound(format: __NtscIntlDate): (value?: Date | number) => string {
  const { bound } = format;
  if (bound !== null) return bound;
  const made = (value?: Date | number): string => __ntsc_intl_date_format(format, __ntsc_intl_instant(value));
  format.bound = made;
  return made;
}
