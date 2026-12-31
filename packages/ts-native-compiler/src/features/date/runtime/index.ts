import {
  nowMs,
  localOffsetSeconds,
  formatLocal,
  formatDate,
  formatTime,
} from "native:time";
import {
  stringFromCharCode,
  stringLength,
  stringSlice,
} from "native:string";
import {
  __ntsc_date_read,
  __ntsc_date_read_day,
  __ntsc_date_read_hour,
  __ntsc_date_read_millisecond,
  __ntsc_date_read_minute,
  __ntsc_date_read_month,
  __ntsc_date_read_offset,
  __ntsc_date_read_second,
  __ntsc_date_read_year,
} from "./parse.ts";

type __NtscDate = {
  __ntsc_date_kind: number;
  __ntsc_date_ms: number;
  __ntsc_date_valid: boolean;
};

type __NtscDateParts = {
  year: number;
  month: number;
  day: number;
  hours: number;
  minutes: number;
  seconds: number;
  milliseconds: number;
};

type __NtscCivil = {
  year: number;
  month: number;
  day: number;
};

const __NTSC_DATE_MS_PER_SECOND = 1000;
const __NTSC_DATE_MS_PER_MINUTE = 60000;
const __NTSC_DATE_MS_PER_HOUR = 3600000;
const __NTSC_DATE_MS_PER_DAY = 86400000;
const __NTSC_DATE_MAX_TIME = 8640000000000000;
const __NTSC_DATE_INFINITY = 1 / 0;
const __NTSC_DATE_DIGITS = "0123456789";
const __NTSC_DATE_WEEKDAYS = "SunMonTueWedThuFriSat";
const __NTSC_DATE_MONTHS = "JanFebMarAprMayJunJulAugSepOctNovDec";

/* -------------------------------------------------------------------------- */
/* numeric helpers                                                             */
/* -------------------------------------------------------------------------- */

function __ntsc_date_nan(): number {
  return 0 / 0;
}

function __ntsc_date_is_nan(value: number): boolean {
  return value !== value;
}

function __ntsc_date_is_finite(value: number): boolean {
  if (value !== value) return false;
  if (value === __NTSC_DATE_INFINITY) return false;
  if (value === -__NTSC_DATE_INFINITY) return false;
  return true;
}

/** ToIntegerOrInfinity: truncates toward zero, keeps NaN and infinities. */
function __ntsc_date_to_integer(value: number): number {
  if (value !== value) return __ntsc_date_nan();
  if (!__ntsc_date_is_finite(value)) return value;
  return value - (value % 1);
}

/** Euclidean modulo with a positive divisor and canonical positive zero. */
function __ntsc_date_mod(value: number, divisor: number): number {
  const rest = value % divisor;
  if (rest === 0) return 0;
  if (rest < 0) return rest + divisor;
  return rest;
}

/** Floor division with a positive divisor. */
function __ntsc_date_floor_div(value: number, divisor: number): number {
  return (value - __ntsc_date_mod(value, divisor)) / divisor;
}

/** TimeClip: NaN outside the +-8.64e15 ms range, integral otherwise. */
function __ntsc_date_time_clip(value: number): number {
  if (!__ntsc_date_is_finite(value)) return __ntsc_date_nan();
  if (value > __NTSC_DATE_MAX_TIME) return __ntsc_date_nan();
  if (value < -__NTSC_DATE_MAX_TIME) return __ntsc_date_nan();
  const truncated = __ntsc_date_to_integer(value);
  if (truncated === 0) return 0;
  return truncated;
}

/* -------------------------------------------------------------------------- */
/* proleptic gregorian calendar (Howard Hinnant's civil algorithms)            */
/* -------------------------------------------------------------------------- */

/** Days since 1970-01-01 for a year / 0-based month / 1-based day. */
function __ntsc_date_days_from_civil(
  year: number,
  month: number,
  day: number,
): number {
  const shiftedYear = month <= 1 ? year - 1 : year;
  const era = __ntsc_date_floor_div(shiftedYear, 400);
  const yearOfEra = shiftedYear - era * 400;
  const marchMonth = month >= 2 ? month - 2 : month + 10;
  const dayOfYear = __ntsc_date_floor_div(153 * marchMonth + 2, 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 +
    __ntsc_date_floor_div(yearOfEra, 4) -
    __ntsc_date_floor_div(yearOfEra, 100) +
    dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

let __ntsc_date_civil_days = 1 / 0;
let __ntsc_date_civil_year = 0;
let __ntsc_date_civil_month = 0;
let __ntsc_date_civil_day = 0;

/**
 * Resolves a day number into year/month/day and keeps the answer.
 *
 * `getFullYear()`, `getMonth()` and `getDate()` on the same date ask three
 * times for the same conversion; reading four fields of one timestamp used to
 * mean four conversions and four short-lived records.
 */
function __ntsc_date_civil_load(days: number): void {
  if (days === __ntsc_date_civil_days) return;
  const shifted = days + 719468;
  const era = __ntsc_date_floor_div(shifted, 146097);
  const dayOfEra = shifted - era * 146097;
  const yearOfEra = __ntsc_date_floor_div(
    dayOfEra -
      __ntsc_date_floor_div(dayOfEra, 1460) +
      __ntsc_date_floor_div(dayOfEra, 36524) -
      __ntsc_date_floor_div(dayOfEra, 146096),
    365,
  );
  const year = yearOfEra + era * 400;
  const dayOfYear =
    dayOfEra -
    (365 * yearOfEra +
      __ntsc_date_floor_div(yearOfEra, 4) -
      __ntsc_date_floor_div(yearOfEra, 100));
  const marchMonth = __ntsc_date_floor_div(5 * dayOfYear + 2, 153);
  const day = dayOfYear - __ntsc_date_floor_div(153 * marchMonth + 2, 5) + 1;
  const month = marchMonth < 10 ? marchMonth + 2 : marchMonth - 10;
  // The key is published last: a reader that sees it already sees the fields.
  __ntsc_date_civil_year = month <= 1 ? year + 1 : year;
  __ntsc_date_civil_month = month;
  __ntsc_date_civil_day = day;
  __ntsc_date_civil_days = days;
}

function __ntsc_date_civil_from_days(days: number): __NtscCivil {
  __ntsc_date_civil_load(days);
  return {
    year: __ntsc_date_civil_year,
    month: __ntsc_date_civil_month,
    day: __ntsc_date_civil_day,
  };
}

/* -------------------------------------------------------------------------- */
/* MakeTime / MakeDay / MakeDate                                               */
/* -------------------------------------------------------------------------- */

function __ntsc_date_make_time(
  hours: number,
  minutes: number,
  seconds: number,
  milliseconds: number,
): number {
  if (!__ntsc_date_is_finite(hours)) return __ntsc_date_nan();
  if (!__ntsc_date_is_finite(minutes)) return __ntsc_date_nan();
  if (!__ntsc_date_is_finite(seconds)) return __ntsc_date_nan();
  if (!__ntsc_date_is_finite(milliseconds)) return __ntsc_date_nan();
  const h = __ntsc_date_to_integer(hours);
  const m = __ntsc_date_to_integer(minutes);
  const s = __ntsc_date_to_integer(seconds);
  const ms = __ntsc_date_to_integer(milliseconds);
  return (
    h * __NTSC_DATE_MS_PER_HOUR +
    m * __NTSC_DATE_MS_PER_MINUTE +
    s * __NTSC_DATE_MS_PER_SECOND +
    ms
  );
}

function __ntsc_date_make_day(
  year: number,
  month: number,
  date: number,
): number {
  if (!__ntsc_date_is_finite(year)) return __ntsc_date_nan();
  if (!__ntsc_date_is_finite(month)) return __ntsc_date_nan();
  if (!__ntsc_date_is_finite(date)) return __ntsc_date_nan();
  const y = __ntsc_date_to_integer(year);
  const m = __ntsc_date_to_integer(month);
  const d = __ntsc_date_to_integer(date);
  const yearWithOverflow = y + __ntsc_date_floor_div(m, 12);
  const monthInYear = __ntsc_date_mod(m, 12);
  if (yearWithOverflow > 300000) return __ntsc_date_nan();
  if (yearWithOverflow < -300000) return __ntsc_date_nan();
  return __ntsc_date_days_from_civil(yearWithOverflow, monthInYear, 1) + d - 1;
}

function __ntsc_date_make_date(day: number, time: number): number {
  if (!__ntsc_date_is_finite(day)) return __ntsc_date_nan();
  if (!__ntsc_date_is_finite(time)) return __ntsc_date_nan();
  return day * __NTSC_DATE_MS_PER_DAY + time;
}

/** MakeFullYear: maps 0..99 onto 1900..1999 (constructor and Date.UTC only). */
function __ntsc_date_make_full_year(year: number): number {
  if (__ntsc_date_is_nan(year)) return __ntsc_date_nan();
  const truncated = __ntsc_date_to_integer(year);
  if (truncated >= 0 && truncated <= 99) return 1900 + truncated;
  return truncated;
}

/* -------------------------------------------------------------------------- */
/* UTC field accessors                                                         */
/* -------------------------------------------------------------------------- */

function __ntsc_date_day_number(time: number): number {
  return __ntsc_date_floor_div(time, __NTSC_DATE_MS_PER_DAY);
}

function __ntsc_date_time_within_day(time: number): number {
  return __ntsc_date_mod(time, __NTSC_DATE_MS_PER_DAY);
}

function __ntsc_date_hour_from_time(time: number): number {
  return __ntsc_date_floor_div(
    __ntsc_date_time_within_day(time),
    __NTSC_DATE_MS_PER_HOUR,
  );
}

function __ntsc_date_minute_from_time(time: number): number {
  return __ntsc_date_mod(
    __ntsc_date_floor_div(time, __NTSC_DATE_MS_PER_MINUTE),
    60,
  );
}

function __ntsc_date_second_from_time(time: number): number {
  return __ntsc_date_mod(
    __ntsc_date_floor_div(time, __NTSC_DATE_MS_PER_SECOND),
    60,
  );
}

function __ntsc_date_ms_from_time(time: number): number {
  return __ntsc_date_mod(time, __NTSC_DATE_MS_PER_SECOND);
}

function __ntsc_date_week_day(time: number): number {
  return __ntsc_date_mod(__ntsc_date_day_number(time) + 4, 7);
}

function __ntsc_date_civil_of(time: number): __NtscCivil {
  return __ntsc_date_civil_from_days(__ntsc_date_day_number(time));
}

function __ntsc_date_parts_of(time: number): __NtscDateParts {
  const civil = __ntsc_date_civil_of(time);
  return {
    year: civil.year,
    month: civil.month,
    day: civil.day,
    hours: __ntsc_date_hour_from_time(time),
    minutes: __ntsc_date_minute_from_time(time),
    seconds: __ntsc_date_second_from_time(time),
    milliseconds: __ntsc_date_ms_from_time(time),
  };
}

/* -------------------------------------------------------------------------- */
/* local time                                                                  */
/* -------------------------------------------------------------------------- */

let __ntsc_date_offset_key = 1 / 0;
let __ntsc_date_offset_value = 0;

/**
 * Offset east of UTC, in ms, for the instant `utcTime`.
 *
 * The answer comes from libc, and a single `getHours()` already needs it twice
 * over; the last instant asked for is kept, which is enough to collapse a whole
 * field-by-field read of one date into one call.
 */
function __ntsc_date_local_offset_ms(utcTime: number): number {
  if (!__ntsc_date_is_finite(utcTime)) return 0;
  if (utcTime === __ntsc_date_offset_key) return __ntsc_date_offset_value;
  const seconds = localOffsetSeconds(utcTime);
  const offset = __ntsc_date_is_nan(seconds)
    ? 0
    : seconds * __NTSC_DATE_MS_PER_SECOND;
  __ntsc_date_offset_value = offset;
  __ntsc_date_offset_key = utcTime;
  return offset;
}

/** LocalTime(t): the wall clock reading of the instant `utcTime`. */
function __ntsc_date_local_time(utcTime: number): number {
  if (!__ntsc_date_is_finite(utcTime)) return __ntsc_date_nan();
  return utcTime + __ntsc_date_local_offset_ms(utcTime);
}

/**
 * UTC(t): the instant whose wall clock reading is `localTime`.
 *
 * A reading inside a spring-forward gap never happened and a reading inside a
 * fall-back fold happened twice, so both candidate offsets — the one in force
 * the day before and the one in force the day after — are tried. A fold keeps
 * the earlier instant and a gap keeps the offset from before the transition,
 * which is what ECMA-262 prescribes.
 */
function __ntsc_date_utc_from_local(localTime: number): number {
  if (!__ntsc_date_is_finite(localTime)) return __ntsc_date_nan();
  const offsetBefore = __ntsc_date_local_offset_ms(
    localTime - __NTSC_DATE_MS_PER_DAY,
  );
  const offsetAfter = __ntsc_date_local_offset_ms(
    localTime + __NTSC_DATE_MS_PER_DAY,
  );
  const candidateBefore = localTime - offsetBefore;
  if (offsetBefore === offsetAfter) return candidateBefore;
  const candidateAfter = localTime - offsetAfter;
  const beforeHolds =
    __ntsc_date_local_offset_ms(candidateBefore) === offsetBefore;
  const afterHolds = __ntsc_date_local_offset_ms(candidateAfter) === offsetAfter;
  if (beforeHolds && afterHolds) {
    return candidateBefore < candidateAfter ? candidateBefore : candidateAfter;
  }
  if (afterHolds && !beforeHolds) return candidateAfter;
  return candidateBefore;
}

function __ntsc_date_build_from_parts(
  parts: __NtscDateParts,
  utc: number,
): number {
  const day = __ntsc_date_make_day(parts.year, parts.month, parts.day);
  const time = __ntsc_date_make_time(
    parts.hours,
    parts.minutes,
    parts.seconds,
    parts.milliseconds,
  );
  const naive = __ntsc_date_make_date(day, time);
  if (__ntsc_date_is_nan(naive)) return __ntsc_date_nan();
  if (utc === 1) return __ntsc_date_time_clip(naive);
  return __ntsc_date_time_clip(__ntsc_date_utc_from_local(naive));
}

/* -------------------------------------------------------------------------- */
/* string formatting                                                           */
/* -------------------------------------------------------------------------- */

function __ntsc_date_digits(value: number, width: number): string {
  let text = "";
  let rest = value;
  while (rest > 0) {
    const digit = __ntsc_date_mod(rest, 10);
    text = stringFromCharCode(48 + digit) + text;
    rest = (rest - digit) / 10;
  }
  if (text === "") text = "0";
  while (stringLength(text) < width) text = "0" + text;
  return text;
}


/**
 * Two-digit fields, which is most of what a timestamp is made of, are cut out
 * of a table instead of being built a character at a time: the digit loop cost
 * two allocations per character and a timestamp has eleven such digits.
 */
const __NTSC_DATE_PAIRS =
  "00010203040506070809101112131415161718192021222324252627282930313233343536373839404142434445464748495051525354555657585960616263646566676869707172737475767778798081828384858687888990919293949596979899";

function __ntsc_date_pad2(value: number): string {
  if (value < 0 || value > 99) return __ntsc_date_digits(value, 2);
  return stringSlice(__NTSC_DATE_PAIRS, value * 2, value * 2 + 2);
}

function __ntsc_date_iso_year(year: number): string {
  if (year < 0) return "-" + __ntsc_date_digits(-year, 6);
  if (year > 9999) return "+" + __ntsc_date_digits(year, 6);
  return __ntsc_date_digits(year, 4);
}

function __ntsc_date_name_at(table: string, index: number): string {
  const start = index * 3;
  return stringSlice(table, start, start + 3);
}

function __ntsc_date_format_iso(time: number): string {
  const parts = __ntsc_date_parts_of(time);
  return (
    __ntsc_date_iso_year(parts.year) +
    "-" +
    __ntsc_date_pad2(parts.month + 1) +
    "-" +
    __ntsc_date_pad2(parts.day) +
    "T" +
    __ntsc_date_pad2(parts.hours) +
    ":" +
    __ntsc_date_pad2(parts.minutes) +
    ":" +
    __ntsc_date_pad2(parts.seconds) +
    "." +
    __ntsc_date_digits(parts.milliseconds, 3) +
    "Z"
  );
}


/* -------------------------------------------------------------------------- */
/* locale strings                                                              */
/*                                                                             */
/* Shaped as en-US, on every host and under every LANG. The exact answer for    */
/* another locale is a CLDR table, which lives in ICU and is not linked; a      */
/* half table that reads the platform locale would also have to name the LC_*   */
/* constants, and those differ between macOS, glibc and bionic. A deterministic */
/* format is the honest contract — the same trade a small-icu node build makes. */
/* -------------------------------------------------------------------------- */

function __ntsc_date_locale_date_of(parts: __NtscDateParts): string {
  return (
    __ntsc_date_digits(parts.month + 1, 1) +
    "/" +
    __ntsc_date_digits(parts.day, 1) +
    "/" +
    __ntsc_date_digits(parts.year, 4)
  );
}

function __ntsc_date_locale_time_of(parts: __NtscDateParts): string {
  const suffix = parts.hours < 12 ? " AM" : " PM";
  let hour = __ntsc_date_mod(parts.hours, 12);
  if (hour === 0) hour = 12;
  return (
    __ntsc_date_digits(hour, 1) +
    ":" +
    __ntsc_date_pad2(parts.minutes) +
    ":" +
    __ntsc_date_pad2(parts.seconds) +
    suffix
  );
}

function __ntsc_date_utc_year(year: number): string {
  if (year < 0) return "-" + __ntsc_date_digits(-year, 4);
  return __ntsc_date_digits(year, 4);
}

function __ntsc_date_format_utc_string(time: number): string {
  const parts = __ntsc_date_parts_of(time);
  return (
    __ntsc_date_name_at(__NTSC_DATE_WEEKDAYS, __ntsc_date_week_day(time)) +
    ", " +
    __ntsc_date_pad2(parts.day) +
    " " +
    __ntsc_date_name_at(__NTSC_DATE_MONTHS, parts.month) +
    " " +
    __ntsc_date_utc_year(parts.year) +
    " " +
    __ntsc_date_pad2(parts.hours) +
    ":" +
    __ntsc_date_pad2(parts.minutes) +
    ":" +
    __ntsc_date_pad2(parts.seconds) +
    " GMT"
  );
}

/** The time of a text (parse.ts), NaN when it is not a date. */
function __ntsc_date_parse_text(text: string): number {
  if (!__ntsc_date_read(text)) return __ntsc_date_nan();
  const time = __ntsc_date_make_date(
    __ntsc_date_days_from_civil(__ntsc_date_read_year, __ntsc_date_read_month, __ntsc_date_read_day),
    __ntsc_date_make_time(__ntsc_date_read_hour, __ntsc_date_read_minute, __ntsc_date_read_second, __ntsc_date_read_millisecond),
  );
  if (__ntsc_date_is_nan(__ntsc_date_read_offset)) return __ntsc_date_time_clip(__ntsc_date_utc_from_local(time));
  return __ntsc_date_time_clip(time - __ntsc_date_read_offset * __NTSC_DATE_MS_PER_MINUTE);
}

/* -------------------------------------------------------------------------- */
/* Date object                                                                 */
/* -------------------------------------------------------------------------- */

const __NTSC_DATE_PART_YEAR = 0;
const __NTSC_DATE_PART_MONTH = 1;
const __NTSC_DATE_PART_DATE = 2;
const __NTSC_DATE_PART_HOURS = 3;
const __NTSC_DATE_PART_MINUTES = 4;
const __NTSC_DATE_PART_SECONDS = 5;
const __NTSC_DATE_PART_MILLISECONDS = 6;

function __ntsc_date_wrap(ms: number, valid: boolean): __NtscDate {
  return { __ntsc_date_kind: 1, __ntsc_date_ms: ms, __ntsc_date_valid: valid };
}

function __ntsc_date_is_date(value: unknown): value is __NtscDate {
  if (value === null || value === undefined) return false;
  return (value as __NtscDate).__ntsc_date_kind === 1;
}

function __ntsc_date_is_valid(value: unknown): value is __NtscDate {
  return __ntsc_date_is_date(value) && value.__ntsc_date_valid;
}

function __ntsc_date_read_ms(date: unknown): number {
  if (!__ntsc_date_is_valid(date)) return __ntsc_date_nan();
  return date.__ntsc_date_ms;
}

function __ntsc_date_from_time(time: number): __NtscDate {
  const clipped = __ntsc_date_time_clip(time);
  if (__ntsc_date_is_nan(clipped)) return __ntsc_date_wrap(0, false);
  return __ntsc_date_wrap(clipped, true);
}

function __ntsc_date_assign(date: __NtscDate, time: number): number {
  const clipped = __ntsc_date_time_clip(time);
  if (__ntsc_date_is_nan(clipped)) {
    date.__ntsc_date_valid = false;
    date.__ntsc_date_ms = 0;
    return clipped;
  }
  date.__ntsc_date_ms = clipped;
  date.__ntsc_date_valid = true;
  return clipped;
}

/** The wall clock reading the setters operate on; invalid dates restart at +0. */
function __ntsc_date_wall_time(date: __NtscDate, utc: number): number {
  if (!date.__ntsc_date_valid) return 0;
  if (utc === 1) return date.__ntsc_date_ms;
  return __ntsc_date_local_time(date.__ntsc_date_ms);
}

function __ntsc_date_ctor_0(): __NtscDate {
  return __ntsc_date_from_time(nowMs());
}

function __ntsc_date_ctor_1(value: unknown): __NtscDate {
  if (__ntsc_date_is_date(value)) {
    return __ntsc_date_wrap(value.__ntsc_date_ms, value.__ntsc_date_valid);
  }
  if (typeof value === "string") {
    return __ntsc_date_from_time(__ntsc_date_parse_text(value as string));
  }
  if (typeof value === "number") {
    return __ntsc_date_from_time(value as number);
  }
  return __ntsc_date_wrap(0, false);
}

function __ntsc_date_ctor_parts(
  year: number,
  month: number,
  day: number,
  hours: number,
  minutes: number,
  seconds: number,
  milliseconds: number,
): __NtscDate {
  const parts: __NtscDateParts = {
    year: __ntsc_date_make_full_year(year),
    month: month,
    day: day,
    hours: hours,
    minutes: minutes,
    seconds: seconds,
    milliseconds: milliseconds,
  };
  return __ntsc_date_from_time(__ntsc_date_build_from_parts(parts, 0));
}

function __ntsc_date_now(): number {
  return __ntsc_date_time_clip(nowMs());
}

function __ntsc_date_parse(text: unknown): number {
  if (typeof text === "string") return __ntsc_date_parse_text(text as string);
  if (typeof text === "number") return __ntsc_date_time_clip(text as number);
  return __ntsc_date_nan();
}

function __ntsc_date_utc(
  year: number,
  month: number,
  day: number,
  hours: number,
  minutes: number,
  seconds: number,
  milliseconds: number,
): number {
  const parts: __NtscDateParts = {
    year: __ntsc_date_make_full_year(year),
    month: month,
    day: day,
    hours: hours,
    minutes: minutes,
    seconds: seconds,
    milliseconds: milliseconds,
  };
  return __ntsc_date_build_from_parts(parts, 1);
}

export function __ntsc_date_get_time(date: unknown): number {
  return __ntsc_date_read_ms(date);
}

function __ntsc_date_value_of(date: unknown): number {
  return __ntsc_date_read_ms(date);
}

function __ntsc_date_set_time(date: unknown, ms: number): number {
  if (!__ntsc_date_is_date(date)) return __ntsc_date_nan();
  return __ntsc_date_assign(date, ms);
}

function __ntsc_date_to_iso_string(date: unknown): string {
  if (!__ntsc_date_is_valid(date)) return "Invalid Date";
  return __ntsc_date_format_iso(date.__ntsc_date_ms);
}

function __ntsc_date_to_utc_string(date: unknown): string {
  if (!__ntsc_date_is_valid(date)) return "Invalid Date";
  return __ntsc_date_format_utc_string(date.__ntsc_date_ms);
}

/**
 * Restores the ECMA-262 spelling of UTC. The platform formatter can only offer
 * the zone abbreviation, so every other zone keeps its abbreviation.
 */
function __ntsc_date_expand_utc_label(text: string): string {
  const length = stringLength(text);
  if (length < 5) return text;
  if (stringSlice(text, length - 5, length) !== "(UTC)") return text;
  return (
    stringSlice(text, 0, length - 5) +
    "(Coordinated Universal Time)"
  );
}

function __ntsc_date_to_string(date: unknown): string {
  if (!__ntsc_date_is_valid(date)) return "Invalid Date";
  return __ntsc_date_expand_utc_label(formatLocal(date.__ntsc_date_ms));
}

function __ntsc_date_to_date_string(date: unknown): string {
  if (!__ntsc_date_is_valid(date)) return "Invalid Date";
  return formatDate(date.__ntsc_date_ms);
}

function __ntsc_date_to_time_string(date: unknown): string {
  if (!__ntsc_date_is_valid(date)) return "Invalid Date";
  return __ntsc_date_expand_utc_label(formatTime(date.__ntsc_date_ms));
}

function __ntsc_date_to_locale_string(date: unknown): string {
  if (!__ntsc_date_is_valid(date)) return "Invalid Date";
  const parts = __ntsc_date_parts_of(
    __ntsc_date_local_time(date.__ntsc_date_ms),
  );
  return (
    __ntsc_date_locale_date_of(parts) + ", " + __ntsc_date_locale_time_of(parts)
  );
}

function __ntsc_date_to_locale_date_string(date: unknown): string {
  if (!__ntsc_date_is_valid(date)) return "Invalid Date";
  return __ntsc_date_locale_date_of(
    __ntsc_date_parts_of(__ntsc_date_local_time(date.__ntsc_date_ms)),
  );
}

function __ntsc_date_to_locale_time_string(date: unknown): string {
  if (!__ntsc_date_is_valid(date)) return "Invalid Date";
  return __ntsc_date_locale_time_of(
    __ntsc_date_parts_of(__ntsc_date_local_time(date.__ntsc_date_ms)),
  );
}

function __ntsc_date_to_json(date: unknown): string | null {
  if (!__ntsc_date_is_valid(date)) return null;
  return __ntsc_date_format_iso(date.__ntsc_date_ms);
}

function __ntsc_date_get_timezone_offset(date: unknown): number {
  if (!__ntsc_date_is_valid(date)) return __ntsc_date_nan();
  const seconds = localOffsetSeconds(date.__ntsc_date_ms);
  if (__ntsc_date_is_nan(seconds)) return 0;
  const minutes = -seconds / 60;
  return minutes - (minutes % 1);
}

function __ntsc_date_field(date: unknown, part: number, utc: number): number {
  if (!__ntsc_date_is_valid(date)) return __ntsc_date_nan();
  const time =
    utc === 1 ? date.__ntsc_date_ms : __ntsc_date_local_time(date.__ntsc_date_ms);
  if (part === __NTSC_DATE_PART_YEAR) {
    __ntsc_date_civil_load(__ntsc_date_day_number(time));
    return __ntsc_date_civil_year;
  }
  if (part === __NTSC_DATE_PART_MONTH) {
    __ntsc_date_civil_load(__ntsc_date_day_number(time));
    return __ntsc_date_civil_month;
  }
  if (part === __NTSC_DATE_PART_DATE) {
    __ntsc_date_civil_load(__ntsc_date_day_number(time));
    return __ntsc_date_civil_day;
  }
  if (part === __NTSC_DATE_PART_HOURS) return __ntsc_date_hour_from_time(time);
  if (part === __NTSC_DATE_PART_MINUTES) return __ntsc_date_minute_from_time(time);
  if (part === __NTSC_DATE_PART_SECONDS) return __ntsc_date_second_from_time(time);
  if (part === __NTSC_DATE_PART_MILLISECONDS) return __ntsc_date_ms_from_time(time);
  if (part === 7) return __ntsc_date_week_day(time);
  return __ntsc_date_nan();
}

function __ntsc_date_set_part(
  date: unknown,
  part: number,
  value: number,
  utc: number,
): number {
  if (!__ntsc_date_is_date(date)) return __ntsc_date_nan();
  const reviving = part === __NTSC_DATE_PART_YEAR;
  if (!date.__ntsc_date_valid && !reviving) return __ntsc_date_nan();
  const parts = __ntsc_date_parts_of(__ntsc_date_wall_time(date, utc));
  if (part === __NTSC_DATE_PART_YEAR) parts.year = value;
  else if (part === __NTSC_DATE_PART_MONTH) parts.month = value;
  else if (part === __NTSC_DATE_PART_DATE) parts.day = value;
  else if (part === __NTSC_DATE_PART_HOURS) parts.hours = value;
  else if (part === __NTSC_DATE_PART_MINUTES) parts.minutes = value;
  else if (part === __NTSC_DATE_PART_SECONDS) parts.seconds = value;
  else if (part === __NTSC_DATE_PART_MILLISECONDS) parts.milliseconds = value;
  else return __ntsc_date_nan();
  return __ntsc_date_assign(date, __ntsc_date_build_from_parts(parts, utc));
}

function __ntsc_date_set_fields(
  date: unknown,
  utc: number,
  reviving: boolean,
  year: number,
  month: number,
  day: number,
  hours: number,
  minutes: number,
  seconds: number,
  milliseconds: number,
): number {
  if (!__ntsc_date_is_date(date)) return __ntsc_date_nan();
  if (!date.__ntsc_date_valid && !reviving) return __ntsc_date_nan();
  const parts: __NtscDateParts = {
    year: year,
    month: month,
    day: day,
    hours: hours,
    minutes: minutes,
    seconds: seconds,
    milliseconds: milliseconds,
  };
  return __ntsc_date_assign(date, __ntsc_date_build_from_parts(parts, utc));
}

function __ntsc_date_get_utc_full_year(date: unknown): number {
  return __ntsc_date_field(date, __NTSC_DATE_PART_YEAR, 1);
}
function __ntsc_date_get_utc_month(date: unknown): number {
  return __ntsc_date_field(date, __NTSC_DATE_PART_MONTH, 1);
}
function __ntsc_date_get_utc_date(date: unknown): number {
  return __ntsc_date_field(date, __NTSC_DATE_PART_DATE, 1);
}
function __ntsc_date_get_utc_hours(date: unknown): number {
  return __ntsc_date_field(date, __NTSC_DATE_PART_HOURS, 1);
}
function __ntsc_date_get_utc_minutes(date: unknown): number {
  return __ntsc_date_field(date, __NTSC_DATE_PART_MINUTES, 1);
}
function __ntsc_date_get_utc_seconds(date: unknown): number {
  return __ntsc_date_field(date, __NTSC_DATE_PART_SECONDS, 1);
}
function __ntsc_date_get_utc_milliseconds(date: unknown): number {
  return __ntsc_date_field(date, __NTSC_DATE_PART_MILLISECONDS, 1);
}
function __ntsc_date_get_utc_day(date: unknown): number {
  return __ntsc_date_field(date, 7, 1);
}
function __ntsc_date_get_full_year(date: unknown): number {
  return __ntsc_date_field(date, __NTSC_DATE_PART_YEAR, 0);
}
function __ntsc_date_get_month(date: unknown): number {
  return __ntsc_date_field(date, __NTSC_DATE_PART_MONTH, 0);
}
function __ntsc_date_get_date(date: unknown): number {
  return __ntsc_date_field(date, __NTSC_DATE_PART_DATE, 0);
}
function __ntsc_date_get_hours(date: unknown): number {
  return __ntsc_date_field(date, __NTSC_DATE_PART_HOURS, 0);
}
function __ntsc_date_get_minutes(date: unknown): number {
  return __ntsc_date_field(date, __NTSC_DATE_PART_MINUTES, 0);
}
function __ntsc_date_get_seconds(date: unknown): number {
  return __ntsc_date_field(date, __NTSC_DATE_PART_SECONDS, 0);
}
function __ntsc_date_get_milliseconds(date: unknown): number {
  return __ntsc_date_field(date, __NTSC_DATE_PART_MILLISECONDS, 0);
}
function __ntsc_date_get_day(date: unknown): number {
  return __ntsc_date_field(date, 7, 0);
}

function __ntsc_date_set_year_fields(
  date: unknown,
  utc: number,
  value: number,
  month?: number,
  dayValue?: number,
): number {
  if (!__ntsc_date_is_date(date)) return __ntsc_date_nan();
  const parts = __ntsc_date_parts_of(__ntsc_date_wall_time(date, utc));
  return __ntsc_date_set_fields(
    date,
    utc,
    true,
    value,
    month !== undefined ? month : parts.month,
    dayValue !== undefined ? dayValue : parts.day,
    parts.hours,
    parts.minutes,
    parts.seconds,
    parts.milliseconds,
  );
}

function __ntsc_date_set_month_fields(
  date: unknown,
  utc: number,
  value: number,
  dayValue?: number,
): number {
  if (!__ntsc_date_is_valid(date)) return __ntsc_date_nan();
  const parts = __ntsc_date_parts_of(__ntsc_date_wall_time(date, utc));
  return __ntsc_date_set_fields(
    date,
    utc,
    false,
    parts.year,
    value,
    dayValue !== undefined ? dayValue : parts.day,
    parts.hours,
    parts.minutes,
    parts.seconds,
    parts.milliseconds,
  );
}

function __ntsc_date_set_hours_fields(
  date: unknown,
  utc: number,
  value: number,
  minutes?: number,
  seconds?: number,
  milliseconds?: number,
): number {
  if (!__ntsc_date_is_valid(date)) return __ntsc_date_nan();
  const parts = __ntsc_date_parts_of(__ntsc_date_wall_time(date, utc));
  return __ntsc_date_set_fields(
    date,
    utc,
    false,
    parts.year,
    parts.month,
    parts.day,
    value,
    minutes !== undefined ? minutes : parts.minutes,
    seconds !== undefined ? seconds : parts.seconds,
    milliseconds !== undefined ? milliseconds : parts.milliseconds,
  );
}

function __ntsc_date_set_minutes_fields(
  date: unknown,
  utc: number,
  value: number,
  seconds?: number,
  milliseconds?: number,
): number {
  if (!__ntsc_date_is_valid(date)) return __ntsc_date_nan();
  const parts = __ntsc_date_parts_of(__ntsc_date_wall_time(date, utc));
  return __ntsc_date_set_fields(
    date,
    utc,
    false,
    parts.year,
    parts.month,
    parts.day,
    parts.hours,
    value,
    seconds !== undefined ? seconds : parts.seconds,
    milliseconds !== undefined ? milliseconds : parts.milliseconds,
  );
}

function __ntsc_date_set_seconds_fields(
  date: unknown,
  utc: number,
  value: number,
  milliseconds?: number,
): number {
  if (!__ntsc_date_is_valid(date)) return __ntsc_date_nan();
  const parts = __ntsc_date_parts_of(__ntsc_date_wall_time(date, utc));
  return __ntsc_date_set_fields(
    date,
    utc,
    false,
    parts.year,
    parts.month,
    parts.day,
    parts.hours,
    parts.minutes,
    value,
    milliseconds !== undefined ? milliseconds : parts.milliseconds,
  );
}

function __ntsc_date_set_utc_full_year(
  date: unknown,
  value: number,
  month?: number,
  dayValue?: number,
): number {
  return __ntsc_date_set_year_fields(date, 1, value, month, dayValue);
}
function __ntsc_date_set_utc_month(
  date: unknown,
  value: number,
  dayValue?: number,
): number {
  return __ntsc_date_set_month_fields(date, 1, value, dayValue);
}
function __ntsc_date_set_utc_date(date: unknown, value: number): number {
  return __ntsc_date_set_part(date, __NTSC_DATE_PART_DATE, value, 1);
}
function __ntsc_date_set_utc_hours(
  date: unknown,
  value: number,
  minutes?: number,
  seconds?: number,
  milliseconds?: number,
): number {
  return __ntsc_date_set_hours_fields(date, 1, value, minutes, seconds, milliseconds);
}
function __ntsc_date_set_utc_minutes(
  date: unknown,
  value: number,
  seconds?: number,
  milliseconds?: number,
): number {
  return __ntsc_date_set_minutes_fields(date, 1, value, seconds, milliseconds);
}
function __ntsc_date_set_utc_seconds(
  date: unknown,
  value: number,
  milliseconds?: number,
): number {
  return __ntsc_date_set_seconds_fields(date, 1, value, milliseconds);
}
function __ntsc_date_set_utc_milliseconds(date: unknown, value: number): number {
  return __ntsc_date_set_part(date, __NTSC_DATE_PART_MILLISECONDS, value, 1);
}

function __ntsc_date_set_full_year(
  date: unknown,
  value: number,
  month?: number,
  dayValue?: number,
): number {
  return __ntsc_date_set_year_fields(date, 0, value, month, dayValue);
}
function __ntsc_date_set_month(
  date: unknown,
  value: number,
  dayValue?: number,
): number {
  return __ntsc_date_set_month_fields(date, 0, value, dayValue);
}
function __ntsc_date_set_date(date: unknown, value: number): number {
  return __ntsc_date_set_part(date, __NTSC_DATE_PART_DATE, value, 0);
}
function __ntsc_date_set_hours(
  date: unknown,
  value: number,
  minutes?: number,
  seconds?: number,
  milliseconds?: number,
): number {
  return __ntsc_date_set_hours_fields(date, 0, value, minutes, seconds, milliseconds);
}
function __ntsc_date_set_minutes(
  date: unknown,
  value: number,
  seconds?: number,
  milliseconds?: number,
): number {
  return __ntsc_date_set_minutes_fields(date, 0, value, seconds, milliseconds);
}
function __ntsc_date_set_seconds(
  date: unknown,
  value: number,
  milliseconds?: number,
): number {
  return __ntsc_date_set_seconds_fields(date, 0, value, milliseconds);
}
function __ntsc_date_set_milliseconds(date: unknown, value: number): number {
  return __ntsc_date_set_part(date, __NTSC_DATE_PART_MILLISECONDS, value, 0);
}
