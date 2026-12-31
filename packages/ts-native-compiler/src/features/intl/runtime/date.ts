/**
 * `Intl.DateTimeFormat` and the `toLocale…String(…)` of a `Date`. What it needs of the language and of the options comes in `form`, a text that the
 * compiler writes for each call (`features/intl/date.ts`): the pattern of each language that the call may have, which `date-raw.ts` reads where it is.
 */
import { foreign, type i32, type ptr } from "native:ffi";
import type { Date } from "native:date";
import { mem } from "native:mem";
import { localOffsetSeconds, nowMs } from "native:time";
import { __ntsc_string_data_address_native, __ntsc_string_from_bytes_native, __ntsc_string_seal_native } from "native:ts";
import "./date-raw.ts";

type __NtscIntlDatePartType = "weekday" | "literal" | "day" | "month" | "year" | "hour" | "minute" | "second" | "dayPeriod";
interface __NtscIntlDatePart {
  type: __NtscIntlDatePartType;
  value: string;
}
/** How many seconds the clock of a zone is ahead of UTC, at `seconds` from 1970. */
type __NtscIntlOffset = (seconds: number) => number;

const __ntsc_intl_date_write = foreign.lib("c").fn<(line: ptr, room: ptr, days: i32, clock: i32, withParts: i32) => i32>("ntsc_intl_date_write");

/** The text, and from 512 the parts. */
const __NTSC_INTL_DATE_ROOM = 640;
const __NTSC_INTL_DATE_PARTS = 512;
let __ntsc_intl_date_room_text = "";
let __ntsc_intl_date_room = 0;

export class __NtscIntlDate {
  form: string;
  locale: string;
  /** 0 the clock of the system, 1 of UTC, 2 of `offset`. */
  clock: number;
  offset: __NtscIntlOffset | undefined;
  /** Where the pattern of the language is in the form. */
  line: number;
  bound: ((value?: Date | number) => string) | null;

  constructor(form: string, locale: string, clock: number, offset: __NtscIntlOffset | undefined) {
    this.form = form;
    this.locale = locale;
    this.clock = clock;
    this.offset = offset;
    this.bound = null;
    const name = "\n" + locale + " \t";
    this.line = __ntsc_string_data_address_native(form) + form.byteIndexOf(name, 0) + name.byteLength;
  }
}

/** The last ones that `toLocaleString` made: the same call in a loop reads its form once. */
const __NTSC_INTL_DATES_KEPT = 8;
const __ntsc_intl_dates: __NtscIntlDate[] = [];
let __ntsc_intl_next_date = 0;

function __ntsc_intl_date_kept(form: string, locale: string, clock: number, offset: __NtscIntlOffset | undefined): __NtscIntlDate {
  for (let index = 0; index < __ntsc_intl_dates.length; index++) {
    const one = __ntsc_intl_dates[index]!;
    if (one.form === form && one.locale === locale && one.clock === clock && one.offset === offset) return one;
  }
  const made = new __NtscIntlDate(form, locale, clock, offset);
  if (__ntsc_intl_dates.length < __NTSC_INTL_DATES_KEPT) __ntsc_intl_dates.push(made);
  else {
    __ntsc_intl_dates[__ntsc_intl_next_date] = made;
    __ntsc_intl_next_date = (__ntsc_intl_next_date + 1) % __NTSC_INTL_DATES_KEPT;
  }
  return made;
}

const __ntsc_intl_date_valid = (ms: number): boolean => ms >= -8640000000000000 && ms <= 8640000000000000;

/** Writes the moment in the room; how many bytes it has. */
function __ntsc_intl_date_put(format: __NtscIntlDate, ms: number, withParts: number): number {
  if (!__ntsc_intl_date_valid(ms)) throw new RangeError("Invalid time value");
  if (__ntsc_intl_date_room === 0) {
    __ntsc_intl_date_room_text = __ntsc_string_from_bytes_native(0, __NTSC_INTL_DATE_ROOM);
    __ntsc_intl_date_room = __ntsc_string_data_address_native(__ntsc_intl_date_room_text);
  }
  const { offset } = format, seconds = Math.floor(Math.trunc(ms) / 1000);
  const here = offset !== undefined ? seconds + offset(seconds) : format.clock === 0 ? seconds + localOffsetSeconds(ms) : seconds, days = Math.floor(here / 86400);
  return __ntsc_intl_date_write(format.line, __ntsc_intl_date_room, days, here - days * 86400, withParts);
}

function __ntsc_intl_date_piece(from: number, size: number): string {
  return __ntsc_string_seal_native(__ntsc_string_from_bytes_native(__ntsc_intl_date_room + from, size));
}

export function __ntsc_intl_date_new(form: string, locale: string, clock: number, offset: __NtscIntlOffset | undefined): __NtscIntlDate {
  return new __NtscIntlDate(form, locale, clock, offset);
}

export function __ntsc_intl_date_format(format: __NtscIntlDate, ms: number | undefined): string {
  return __ntsc_intl_date_piece(0, __ntsc_intl_date_put(format, ms === undefined ? nowMs() : ms, 0));
}

export function __ntsc_intl_date_text(ms: number, form: string, locale: string, clock: number, offset: __NtscIntlOffset | undefined): string {
  return __ntsc_intl_date_valid(ms) ? __ntsc_intl_date_format(__ntsc_intl_date_kept(form, locale, clock, offset), ms) : "Invalid Date";
}

/** What the kinds of `date-raw.ts` are. */
function __ntsc_intl_date_kind(kind: number): __NtscIntlDatePartType {
  switch (kind) {
    case 1: return "weekday";
    case 2: return "literal";
    case 3: return "day";
    case 4: return "month";
    case 5: return "year";
    case 6: return "hour";
    case 7: return "minute";
    case 8: return "second";
    default: return "dayPeriod";
  }
}

export function __ntsc_intl_date_parts(format: __NtscIntlDate, ms: number | undefined): __NtscIntlDatePart[] {
  const size = __ntsc_intl_date_put(format, ms === undefined ? nowMs() : ms, 1), parts: __NtscIntlDatePart[] = [];
  let at = __ntsc_intl_date_room + __NTSC_INTL_DATE_PARTS, start = 0;
  while (start < size) {
    const kind = mem.readU32(at, 0) >> 16;
    at += 4;
    const end = mem.readU32(at, 0) & 65535;
    parts.push({ type: __ntsc_intl_date_kind(kind), value: __ntsc_intl_date_piece(start, end - start) });
    start = end;
  }
  return parts;
}
