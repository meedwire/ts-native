/**
 * Differential gate for native:date.
 *
 * Every case is compiled once as a native program and run again, verbatim, on
 * the host engines: bun is the blocking baseline and node is reported when it
 * disagrees with bun. Each group runs under several zones, because almost every
 * defect this suite has caught so far — a doubled pre-1900 offset, a reading
 * inside a daylight-saving gap, an offset that was only accurate to the minute —
 * is invisible under TZ=UTC.
 *
 *   bun run scripts/compiler/check-date-parity.ts
 *   bun run scripts/compiler/check-date-parity.ts --group=parse_grammar
 *   bun run scripts/compiler/check-date-parity.ts --tz=America/Sao_Paulo
 */
import { rmSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { spawnSync } from "child_process";
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

interface ParityCase {
  id: string;
  /** Source shared by both sides; `Date` resolves to native:date or to the host global. */
  code: string;
  /** Overrides `code` on the host side when the shared text needs TypeScript syntax. */
  jsCode?: string;
}

interface ParityGroup {
  id: string;
  timezones: string[];
  cases: ParityCase[];
}


interface NegativeCompileCase {
  id: string;
  nativeTsSource: string;
  expectedErrorIncludes: string[];
}

interface ExecResult {
  status: number;
  output: string;
  command: string;
}

const ROOT = resolve(import.meta.dir, "../..");
const WORKDIR = scratchFolder("ntsc-date-parity");

const TZ_ALL = [
  "UTC",
  "America/Sao_Paulo",
  "Asia/Kolkata",
  "Europe/Berlin",
  "America/New_York",
  "Australia/Lord_Howe",
];
const TZ_UTC = ["UTC"];

/**
 * Cases that diverge on purpose. `toString()` and `toTimeString()` name the zone
 * with the abbreviation libc reports (`-03`, `CET`); ECMA-262 asks for the CLDR
 * long name ("Brasilia Standard Time"), which lives in ICU and is not linked
 * here. UTC is spelled out by the date runtime so the common case still matches
 * byte for byte. The abbreviation itself varies between platforms, so a case
 * that stops diverging is reported and not failed.
 */
const KNOWN_DIVERGENCES: Record<string, string> = {
  "strings_local/str_epoch": "nome longo da zona exige ICU",
  "strings_local/str_modern": "nome longo da zona exige ICU",
  "strings_local/str_summer": "nome longo da zona exige ICU",
  "strings_local/str_neg": "nome longo da zona exige ICU",
  "strings_local/time_str": "nome longo da zona exige ICU",
  "strings_local/time_str_summer": "nome longo da zona exige ICU",
};

const GROUPS: ParityGroup[] = [
  {
    id: "ctor_ms",
    timezones: TZ_UTC,
    cases: [
      { id: "zero", code: `console.log("zero", new Date(0).getTime());` },
      { id: "one", code: `console.log("one", new Date(1).getTime());` },
      { id: "neg_one", code: `console.log("neg_one", new Date(-1).getTime());` },
      { id: "frac_pos", code: `console.log("frac_pos", new Date(1.7).getTime());` },
      { id: "frac_neg", code: `console.log("frac_neg", new Date(-1.7).getTime());` },
      { id: "frac_half", code: `console.log("frac_half", new Date(1500.5).getTime());` },
      { id: "nan_arg", code: `console.log("nan_arg", new Date(0 / 0).getTime());` },
      { id: "max_clip", code: `console.log("max_clip", new Date(8640000000000000).getTime());` },
      { id: "over_clip", code: `console.log("over_clip", new Date(8640000000000001).getTime());` },
      { id: "min_clip", code: `console.log("min_clip", new Date(-8640000000000000).getTime());` },
      { id: "under_clip", code: `console.log("under_clip", new Date(-8640000000000001).getTime());` },
      { id: "inf", code: `console.log("inf", new Date(1 / 0).getTime());` },
      { id: "neg_inf", code: `console.log("neg_inf", new Date(-1 / 0).getTime());` },
      { id: "neg_zero", code: `console.log("neg_zero", new Date(-0).getTime());` },
      { id: "big_pos", code: `console.log("big_pos", new Date(1700000000123).getTime());` },
      { id: "big_neg", code: `console.log("big_neg", new Date(-1700000000123).getTime());` },
      { id: "copy", code: `const c0 = new Date(123456789); console.log("copy", new Date(c0).getTime());` },
      { id: "copy_invalid", code: `const c1 = new Date("nope"); const c2 = new Date(c1); console.log("copy_invalid", c2.getTime(), c2.toString());` },
    ],
  },
  {
    id: "ctor_string_iso",
    timezones: TZ_ALL,
    cases: [
      { id: "iso_full_z", code: `console.log("iso_full_z", new Date("1970-01-01T00:00:00.000Z").getTime());` },
      { id: "iso_full_z2", code: `console.log("iso_full_z2", new Date("2024-03-10T12:34:56.789Z").getTime());` },
      { id: "iso_no_ms", code: `console.log("iso_no_ms", new Date("2024-03-10T12:34:56Z").getTime());` },
      { id: "iso_no_sec", code: `console.log("iso_no_sec", new Date("2024-03-10T12:34Z").getTime());` },
      { id: "iso_date_only", code: `console.log("iso_date_only", new Date("2024-03-10").getTime());` },
      { id: "iso_year_month", code: `console.log("iso_year_month", new Date("2024-03").getTime());` },
      { id: "iso_year_only", code: `console.log("iso_year_only", new Date("2024").getTime());` },
      { id: "iso_local_naive", code: `console.log("iso_local_naive", new Date("2024-03-10T12:34:56").getTime());` },
      { id: "iso_offset_plus", code: `console.log("iso_offset_plus", new Date("2024-03-10T12:00:00+02:00").getTime());` },
      { id: "iso_offset_minus", code: `console.log("iso_offset_minus", new Date("2024-03-10T12:00:00-03:00").getTime());` },
      { id: "iso_offset_nocolon", code: `console.log("iso_offset_nocolon", new Date("2024-03-10T12:00:00+0200").getTime());` },
      { id: "iso_lower_z", code: `console.log("iso_lower_z", new Date("2024-03-10t12:00:00z").getTime());` },
      { id: "iso_one_ms_digit", code: `console.log("iso_one_ms_digit", new Date("2024-03-10T00:00:00.5Z").getTime());` },
      { id: "iso_six_ms_digits", code: `console.log("iso_six_ms_digits", new Date("2024-03-10T00:00:00.123456Z").getTime());` },
      { id: "iso_expanded_pos", code: `console.log("iso_expanded_pos", new Date("+010000-01-01T00:00:00.000Z").getTime());` },
      { id: "iso_expanded_neg", code: `console.log("iso_expanded_neg", new Date("-000001-01-01T00:00:00.000Z").getTime());` },
      { id: "iso_pre_1970", code: `console.log("iso_pre_1970", new Date("1969-07-20T20:17:40.123Z").getTime());` },
      { id: "iso_leap_day", code: `console.log("iso_leap_day", new Date("2024-02-29T00:00:00Z").getTime());` },
      { id: "iso_bad_month", code: `console.log("iso_bad_month", new Date("2024-13-01T00:00:00Z").getTime());` },
      { id: "iso_bad_day", code: `console.log("iso_bad_day", new Date("2024-02-30T00:00:00Z").getTime());` },
      { id: "iso_hour_24", code: `console.log("iso_hour_24", new Date("2024-03-10T24:00:00Z").getTime());` },
      { id: "iso_leap_second", code: `console.log("iso_leap_second", new Date("2016-12-31T23:59:60Z").getTime());` },
      { id: "empty_string", code: `console.log("empty_string", new Date("").getTime());` },
      { id: "garbage", code: `console.log("garbage", new Date("not-a-date").getTime());` },
      { id: "space_pad", code: `console.log("space_pad", new Date("  2024-03-10T00:00:00Z  ").getTime());` },
    ],
  },
  {
    id: "ctor_string_legacy",
    timezones: TZ_ALL,
    cases: [
      { id: "rfc2822_gmt", code: `console.log("rfc2822_gmt", new Date("Sun, 10 Mar 2024 00:00:00 GMT").getTime());` },
      { id: "rfc2822_offset", code: `console.log("rfc2822_offset", new Date("Sun, 10 Mar 2024 00:00:00 +0300").getTime());` },
      { id: "legacy_us", code: `console.log("legacy_us", new Date("March 10, 2024").getTime());` },
      { id: "legacy_us_time", code: `console.log("legacy_us_time", new Date("March 10, 2024 10:30:00").getTime());` },
      { id: "legacy_slash", code: `console.log("legacy_slash", new Date("3/10/2024").getTime());` },
      { id: "legacy_tostring", code: `console.log("legacy_tostring", new Date("Thu Jan 01 1970 00:00:00 GMT+0000").getTime());` },
      { id: "legacy_utc_string", code: `console.log("legacy_utc_string", new Date("Thu, 01 Jan 1970 00:00:00 GMT").getTime());` },
    ],
  },
  {
    id: "ctor_parts",
    timezones: TZ_ALL,
    cases: [
      { id: "full", code: `console.log("full", new Date(2024, 2, 10, 12, 34, 56, 789).getTime());` },
      { id: "y_m", code: `console.log("y_m", new Date(2024, 2).getTime());` },
      { id: "y_m_d", code: `console.log("y_m_d", new Date(2024, 2, 10).getTime());` },
      { id: "y_m_d_h", code: `console.log("y_m_d_h", new Date(2024, 2, 10, 5).getTime());` },
      { id: "two_digit_year_99", code: `console.log("two_digit_year_99", new Date(99, 0, 1).getTime());` },
      { id: "two_digit_year_0", code: `console.log("two_digit_year_0", new Date(0, 0, 1).getTime());` },
      { id: "two_digit_year_70", code: `console.log("two_digit_year_70", new Date(70, 0, 1).getTime());` },
      { id: "year_100", code: `console.log("year_100", new Date(100, 0, 1).getTime());` },
      { id: "month_overflow", code: `console.log("month_overflow", new Date(2024, 12, 1).getTime());` },
      { id: "month_overflow_big", code: `console.log("month_overflow_big", new Date(2024, 25, 1).getTime());` },
      { id: "month_negative", code: `console.log("month_negative", new Date(2024, -1, 1).getTime());` },
      { id: "day_zero", code: `console.log("day_zero", new Date(2024, 2, 0).getTime());` },
      { id: "day_overflow", code: `console.log("day_overflow", new Date(2024, 1, 30).getTime());` },
      { id: "day_negative", code: `console.log("day_negative", new Date(2024, 2, -5).getTime());` },
      { id: "hour_24", code: `console.log("hour_24", new Date(2024, 2, 10, 24).getTime());` },
      { id: "minute_overflow", code: `console.log("minute_overflow", new Date(2024, 2, 10, 0, 90).getTime());` },
      { id: "second_overflow", code: `console.log("second_overflow", new Date(2024, 2, 10, 0, 0, 90).getTime());` },
      { id: "ms_overflow", code: `console.log("ms_overflow", new Date(2024, 2, 10, 0, 0, 0, 1500).getTime());` },
      { id: "ms_negative", code: `console.log("ms_negative", new Date(2024, 2, 10, 0, 0, 0, -1).getTime());` },
      { id: "nan_part", code: `console.log("nan_part", new Date(2024, 0 / 0, 1).getTime());` },
      { id: "frac_part", code: `console.log("frac_part", new Date(2024, 2, 10.9).getTime());` },
      { id: "year_negative", code: `console.log("year_negative", new Date(-1, 0, 1).getTime());` },
      { id: "year_1900", code: `console.log("year_1900", new Date(1900, 0, 1).getTime());` },
      { id: "year_1800", code: `console.log("year_1800", new Date(1800, 5, 15).getTime());` },
      { id: "year_2100", code: `console.log("year_2100", new Date(2100, 5, 15).getTime());` },
      { id: "dst_spring_gap", code: `console.log("dst_spring_gap", new Date(2024, 2, 31, 2, 30, 0).getTime());` },
      { id: "dst_fall_dup", code: `console.log("dst_fall_dup", new Date(2024, 9, 27, 2, 30, 0).getTime());` },
    ],
  },
  {
    id: "statics",
    timezones: TZ_ALL,
    cases: [
      { id: "utc_full", code: `console.log("utc_full", Date.UTC(2024, 2, 10, 12, 34, 56, 789));` },
      { id: "utc_year_only", code: `console.log("utc_year_only", Date.UTC(2024));` },
      { id: "utc_y_m", code: `console.log("utc_y_m", Date.UTC(2024, 2));` },
      { id: "utc_two_digit", code: `console.log("utc_two_digit", Date.UTC(99, 0, 1));` },
      { id: "utc_month_overflow", code: `console.log("utc_month_overflow", Date.UTC(2024, 14, 1));` },
      { id: "utc_day_zero", code: `console.log("utc_day_zero", Date.UTC(2024, 2, 0));` },
      { id: "utc_nan", code: `console.log("utc_nan", Date.UTC(2024, 0 / 0));` },
      { id: "utc_neg_year", code: `console.log("utc_neg_year", Date.UTC(-1, 0, 1));` },
      { id: "parse_iso", code: `console.log("parse_iso", Date.parse("2024-03-10T12:34:56.789Z"));` },
      { id: "parse_date_only", code: `console.log("parse_date_only", Date.parse("2024-03-10"));` },
      { id: "parse_naive", code: `console.log("parse_naive", Date.parse("2024-03-10T12:34:56"));` },
      { id: "parse_invalid", code: `console.log("parse_invalid", Date.parse("nope"));` },
      { id: "parse_empty", code: `console.log("parse_empty", Date.parse(""));` },
      { id: "parse_number_like", code: `console.log("parse_number_like", Date.parse("0"));` },
      { id: "now_is_sane", code: `const nw = Date.now(); console.log("now_is_sane", nw > 1700000000000, nw < 4000000000000);` },
      { id: "now_vs_ctor", code: `const n1 = Date.now(); const n2 = new Date().getTime(); console.log("now_vs_ctor", n2 >= n1, n2 - n1 < 5000);` },
    ],
  },
  {
    id: "getters_utc",
    timezones: TZ_ALL,
    cases: [
      { id: "epoch", code: `const g0 = new Date(0); console.log("epoch", g0.getUTCFullYear(), g0.getUTCMonth(), g0.getUTCDate(), g0.getUTCHours(), g0.getUTCMinutes(), g0.getUTCSeconds(), g0.getUTCMilliseconds(), g0.getUTCDay());` },
      { id: "modern", code: `const g1 = new Date(1710074096789); console.log("modern", g1.getUTCFullYear(), g1.getUTCMonth(), g1.getUTCDate(), g1.getUTCHours(), g1.getUTCMinutes(), g1.getUTCSeconds(), g1.getUTCMilliseconds(), g1.getUTCDay());` },
      { id: "pre_epoch", code: `const g2 = new Date(-1); console.log("pre_epoch", g2.getUTCFullYear(), g2.getUTCMonth(), g2.getUTCDate(), g2.getUTCHours(), g2.getUTCMinutes(), g2.getUTCSeconds(), g2.getUTCMilliseconds(), g2.getUTCDay());` },
      { id: "pre_epoch_far", code: `const g3 = new Date(-1700000000123); console.log("pre_epoch_far", g3.getUTCFullYear(), g3.getUTCMonth(), g3.getUTCDate(), g3.getUTCHours(), g3.getUTCMinutes(), g3.getUTCSeconds(), g3.getUTCMilliseconds(), g3.getUTCDay());` },
      { id: "pre_epoch_ms", code: `const g4 = new Date(-500); console.log("pre_epoch_ms", g4.getUTCSeconds(), g4.getUTCMilliseconds());` },
      { id: "leap_day", code: `const g5 = new Date(Date.UTC(2024, 1, 29, 23, 59, 59, 999)); console.log("leap_day", g5.getUTCFullYear(), g5.getUTCMonth(), g5.getUTCDate(), g5.getUTCDay());` },
      { id: "year_1", code: `const g6 = new Date(-62135596800000); console.log("year_1", g6.getUTCFullYear(), g6.getUTCMonth(), g6.getUTCDate(), g6.getUTCDay());` },
      { id: "year_max", code: `const g7 = new Date(8640000000000000); console.log("year_max", g7.getUTCFullYear(), g7.getUTCMonth(), g7.getUTCDate(), g7.getUTCDay());` },
      { id: "year_min", code: `const g8 = new Date(-8640000000000000); console.log("year_min", g8.getUTCFullYear(), g8.getUTCMonth(), g8.getUTCDate(), g8.getUTCDay());` },
      { id: "invalid_getters", code: `const g9 = new Date("nope"); console.log("invalid_getters", g9.getUTCFullYear(), g9.getUTCMonth(), g9.getUTCDate(), g9.getUTCDay(), g9.getTimezoneOffset());` },
      { id: "dow_sweep", code: `const ga = new Date(Date.UTC(2024, 2, 10)); const gb = new Date(Date.UTC(2024, 2, 11)); const gc = new Date(Date.UTC(2024, 2, 16)); console.log("dow_sweep", ga.getUTCDay(), gb.getUTCDay(), gc.getUTCDay());` },
    ],
  },
  {
    id: "getters_local",
    timezones: TZ_ALL,
    cases: [
      { id: "epoch_local", code: `const l0 = new Date(0); console.log("epoch_local", l0.getFullYear(), l0.getMonth(), l0.getDate(), l0.getHours(), l0.getMinutes(), l0.getSeconds(), l0.getMilliseconds(), l0.getDay());` },
      { id: "modern_local", code: `const l1 = new Date(1710074096789); console.log("modern_local", l1.getFullYear(), l1.getMonth(), l1.getDate(), l1.getHours(), l1.getMinutes(), l1.getSeconds(), l1.getMilliseconds(), l1.getDay());` },
      { id: "pre_epoch_local", code: `const l2 = new Date(-1); console.log("pre_epoch_local", l2.getFullYear(), l2.getMonth(), l2.getDate(), l2.getHours(), l2.getMinutes(), l2.getSeconds(), l2.getMilliseconds(), l2.getDay());` },
      { id: "tz_offset_epoch", code: `console.log("tz_offset_epoch", new Date(0).getTimezoneOffset());` },
      { id: "tz_offset_summer", code: `console.log("tz_offset_summer", new Date(Date.UTC(2024, 6, 1)).getTimezoneOffset());` },
      { id: "tz_offset_winter", code: `console.log("tz_offset_winter", new Date(Date.UTC(2024, 0, 1)).getTimezoneOffset());` },
      { id: "tz_offset_1900", code: `console.log("tz_offset_1900", new Date(Date.UTC(1900, 0, 1)).getTimezoneOffset());` },
      { id: "tz_offset_2100", code: `console.log("tz_offset_2100", new Date(Date.UTC(2100, 0, 1)).getTimezoneOffset());` },
      { id: "dst_boundary_before", code: `const l3 = new Date(Date.UTC(2024, 2, 31, 0, 59, 59)); console.log("dst_boundary_before", l3.getHours(), l3.getTimezoneOffset());` },
      { id: "dst_boundary_after", code: `const l4 = new Date(Date.UTC(2024, 2, 31, 1, 0, 1)); console.log("dst_boundary_after", l4.getHours(), l4.getTimezoneOffset());` },
      { id: "local_pre_epoch_far", code: `const l5 = new Date(-1700000000123); console.log("local_pre_epoch_far", l5.getFullYear(), l5.getMonth(), l5.getDate(), l5.getHours(), l5.getMinutes(), l5.getSeconds(), l5.getMilliseconds(), l5.getDay());` },
      { id: "local_year_max", code: `const l6 = new Date(8640000000000000); console.log("local_year_max", l6.getFullYear(), l6.getMonth(), l6.getDate(), l6.getHours());` },
      { id: "local_year_min", code: `const l7 = new Date(-8640000000000000); console.log("local_year_min", l7.getFullYear(), l7.getMonth(), l7.getDate(), l7.getHours());` },
    ],
  },

  {
    id: "setters_utc",
    timezones: TZ_ALL,
    cases: [
      { id: "set_time", code: `const s0 = new Date(0); const r0 = s0.setTime(123456); console.log("set_time", r0, s0.getTime());` },
      { id: "set_time_nan", code: `const s1 = new Date(0); const r1 = s1.setTime(0 / 0); console.log("set_time_nan", r1, s1.getTime(), s1.toString());` },
      { id: "set_time_frac", code: `const s2 = new Date(0); const r2 = s2.setTime(1.9); console.log("set_time_frac", r2, s2.getTime());` },
      { id: "set_time_clip", code: `const s3 = new Date(0); const r3 = s3.setTime(8640000000000001); console.log("set_time_clip", r3, s3.getTime());` },
      { id: "set_utc_full_year", code: `const s4 = new Date(0); const r4 = s4.setUTCFullYear(2001); console.log("set_utc_full_year", r4, s4.toISOString());` },
      { id: "set_utc_full_year_3", code: `const s5 = new Date(0); const r5 = s5.setUTCFullYear(2001, 5, 20); console.log("set_utc_full_year_3", r5, s5.toISOString());` },
      { id: "set_utc_full_year_leap", code: `const s6 = new Date(Date.UTC(2024, 1, 29)); const r6 = s6.setUTCFullYear(2023); console.log("set_utc_full_year_leap", r6, s6.toISOString());` },
      { id: "set_utc_month", code: `const s7 = new Date(0); const r7 = s7.setUTCMonth(5); console.log("set_utc_month", r7, s7.toISOString());` },
      { id: "set_utc_month_overflow", code: `const s8 = new Date(0); const r8 = s8.setUTCMonth(13); console.log("set_utc_month_overflow", r8, s8.toISOString());` },
      { id: "set_utc_month_neg", code: `const s9 = new Date(0); const r9 = s9.setUTCMonth(-1); console.log("set_utc_month_neg", r9, s9.toISOString());` },
      { id: "set_utc_month_2arg", code: `const sa = new Date(0); const ra = sa.setUTCMonth(5, 20); console.log("set_utc_month_2arg", ra, sa.toISOString());` },
      { id: "set_utc_month_31", code: `const sb = new Date(Date.UTC(2024, 0, 31)); const rb = sb.setUTCMonth(1); console.log("set_utc_month_31", rb, sb.toISOString());` },
      { id: "set_utc_date", code: `const sc = new Date(0); const rc = sc.setUTCDate(15); console.log("set_utc_date", rc, sc.toISOString());` },
      { id: "set_utc_date_zero", code: `const sd = new Date(Date.UTC(2024, 2, 10)); const rd = sd.setUTCDate(0); console.log("set_utc_date_zero", rd, sd.toISOString());` },
      { id: "set_utc_date_overflow", code: `const se = new Date(Date.UTC(2024, 0, 1)); const re = se.setUTCDate(40); console.log("set_utc_date_overflow", re, se.toISOString());` },
      { id: "set_utc_date_neg", code: `const sf = new Date(Date.UTC(2024, 0, 15)); const rf = sf.setUTCDate(-3); console.log("set_utc_date_neg", rf, sf.toISOString());` },
      { id: "set_utc_hours", code: `const sg = new Date(0); const rg = sg.setUTCHours(10, 20, 30, 40); console.log("set_utc_hours", rg, sg.toISOString());` },
      { id: "set_utc_hours_overflow", code: `const sh = new Date(0); const rh = sh.setUTCHours(25); console.log("set_utc_hours_overflow", rh, sh.toISOString());` },
      { id: "set_utc_hours_neg", code: `const si = new Date(Date.UTC(2024, 2, 10)); const ri = si.setUTCHours(-1); console.log("set_utc_hours_neg", ri, si.toISOString());` },
      { id: "set_utc_minutes", code: `const sj = new Date(0); const rj = sj.setUTCMinutes(90, 90, 1500); console.log("set_utc_minutes", rj, sj.toISOString());` },
      { id: "set_utc_seconds", code: `const sk = new Date(0); const rk = sk.setUTCSeconds(-1); console.log("set_utc_seconds", rk, sk.toISOString());` },
      { id: "set_utc_ms", code: `const sl = new Date(0); const rl = sl.setUTCMilliseconds(-1); console.log("set_utc_ms", rl, sl.toISOString());` },
      { id: "set_utc_ms_big", code: `const sm = new Date(0); const rm = sm.setUTCMilliseconds(86400000); console.log("set_utc_ms_big", rm, sm.toISOString());` },
      { id: "set_utc_nan_arg", code: `const sn = new Date(0); const rn = sn.setUTCMonth(0 / 0); console.log("set_utc_nan_arg", rn, sn.getTime(), sn.toString());` },
      { id: "set_frac_arg", code: `const so = new Date(0); const ro = so.setUTCDate(15.9); console.log("set_frac_arg", ro, so.getTime());` },
    ],
  },
  {
    id: "setters_local",
    timezones: TZ_ALL,
    cases: [
      { id: "set_full_year", code: `const t0 = new Date(0); const u0 = t0.setFullYear(2001); console.log("set_full_year", u0, t0.getFullYear(), t0.getMonth(), t0.getDate());` },
      { id: "set_full_year_3", code: `const t1 = new Date(0); const u1 = t1.setFullYear(2001, 5, 20); console.log("set_full_year_3", u1, t1.getFullYear(), t1.getMonth(), t1.getDate());` },
      { id: "set_month", code: `const t2 = new Date(0); const u2 = t2.setMonth(5); console.log("set_month", u2, t2.getMonth(), t2.getDate());` },
      { id: "set_month_2arg", code: `const t3 = new Date(0); const u3 = t3.setMonth(5, 20); console.log("set_month_2arg", u3, t3.getMonth(), t3.getDate());` },
      { id: "set_date", code: `const t4 = new Date(0); const u4 = t4.setDate(15); console.log("set_date", u4, t4.getDate());` },
      { id: "set_date_zero", code: `const t5 = new Date(0); const u5 = t5.setDate(0); console.log("set_date_zero", u5, t5.getMonth(), t5.getDate());` },
      { id: "set_hours", code: `const t6 = new Date(0); const u6 = t6.setHours(10, 20, 30, 40); console.log("set_hours", u6, t6.getHours(), t6.getMinutes(), t6.getSeconds(), t6.getMilliseconds());` },
      { id: "set_hours_overflow", code: `const t7 = new Date(0); const u7 = t7.setHours(26); console.log("set_hours_overflow", u7, t7.getDate(), t7.getHours());` },
      { id: "set_minutes", code: `const t8 = new Date(0); const u8 = t8.setMinutes(90); console.log("set_minutes", u8, t8.getHours(), t8.getMinutes());` },
      { id: "set_seconds", code: `const t9 = new Date(0); const u9 = t9.setSeconds(90, 500); console.log("set_seconds", u9, t9.getMinutes(), t9.getSeconds(), t9.getMilliseconds());` },
      { id: "set_ms", code: `const ta = new Date(0); const ua = ta.setMilliseconds(1500); console.log("set_ms", ua, ta.getSeconds(), ta.getMilliseconds());` },
      { id: "set_hours_dst_gap", code: `const tb = new Date(2024, 2, 31); const ub = tb.setHours(2, 30); console.log("set_hours_dst_gap", ub, tb.getHours(), tb.getMinutes());` },
      { id: "set_date_across_dst", code: `const tc = new Date(2024, 0, 15, 12); const uc = tc.setMonth(6); console.log("set_date_across_dst", uc, tc.getHours(), tc.getMonth());` },
      { id: "set_full_year_two_digit", code: `const td = new Date(0); const ud = td.setFullYear(99); console.log("set_full_year_two_digit", ud, td.getFullYear());` },
    ],
  },
  {
    id: "setters_invalid",
    timezones: TZ_UTC,
    cases: [
      { id: "revive_set_full_year", code: `const v0 = new Date("nope"); const w0 = v0.setFullYear(2001); console.log("revive_set_full_year", w0, v0.getTime(), v0.toString());` },
      { id: "revive_set_utc_full_year", code: `const v1 = new Date("nope"); const w1 = v1.setUTCFullYear(2001); console.log("revive_set_utc_full_year", w1, v1.getTime(), v1.toString());` },
      { id: "invalid_set_month", code: `const v2 = new Date("nope"); const w2 = v2.setMonth(5); console.log("invalid_set_month", w2, v2.getTime());` },
      { id: "invalid_set_date", code: `const v3 = new Date("nope"); const w3 = v3.setDate(5); console.log("invalid_set_date", w3, v3.getTime());` },
      { id: "invalid_set_hours", code: `const v4 = new Date("nope"); const w4 = v4.setHours(5); console.log("invalid_set_hours", w4, v4.getTime());` },
      { id: "invalid_set_time_revive", code: `const v5 = new Date("nope"); const w5 = v5.setTime(1000); console.log("invalid_set_time_revive", w5, v5.getTime(), v5.toISOString());` },
      { id: "overflow_then_invalid", code: `const v6 = new Date(0); const w6 = v6.setUTCFullYear(300000); console.log("overflow_then_invalid", w6, v6.getTime(), v6.toString());` },
      { id: "set_utc_full_year_neg", code: `const v7 = new Date(0); const w7 = v7.setUTCFullYear(-1); console.log("set_utc_full_year_neg", w7, v7.getTime());` },
      { id: "set_utc_full_year_0", code: `const v8 = new Date(0); const w8 = v8.setUTCFullYear(0); console.log("set_utc_full_year_0", w8, v8.getTime());` },
      { id: "set_utc_full_year_1899", code: `const v9 = new Date(0); const w9 = v9.setUTCFullYear(1899); console.log("set_utc_full_year_1899", w9, v9.getTime());` },
      { id: "chain_after_invalid", code: `const va = new Date(0); va.setUTCMonth(0 / 0); const wa = va.setUTCMonth(3); console.log("chain_after_invalid", wa, va.getTime());` },
    ],
  },
  {
    id: "strings_utc_range",
    timezones: TZ_ALL,
    cases: [
      { id: "iso_epoch", code: `console.log("iso_epoch", new Date(0).toISOString());` },
      { id: "iso_modern", code: `console.log("iso_modern", new Date(1710074096789).toISOString());` },
      { id: "iso_neg_1", code: `console.log("iso_neg_1", new Date(-1).toISOString());` },
      { id: "iso_neg_500", code: `console.log("iso_neg_500", new Date(-500).toISOString());` },
      { id: "iso_neg_far", code: `console.log("iso_neg_far", new Date(-1700000000123).toISOString());` },
      { id: "iso_year_max", code: `console.log("iso_year_max", new Date(8640000000000000).toISOString());` },
      { id: "iso_year_min", code: `console.log("iso_year_min", new Date(-8640000000000000).toISOString());` },
      { id: "iso_year_1", code: `console.log("iso_year_1", new Date(-62135596800000).toISOString());` },
      { id: "iso_year_999", code: `console.log("iso_year_999", new Date(Date.UTC(999, 0, 1)).toISOString());` },
      { id: "iso_year_12345", code: `console.log("iso_year_12345", new Date(Date.UTC(12345, 0, 1)).toISOString());` },
      { id: "utc_epoch", code: `console.log("utc_epoch", new Date(0).toUTCString());` },
      { id: "utc_modern", code: `console.log("utc_modern", new Date(1710074096789).toUTCString());` },
      { id: "utc_neg", code: `console.log("utc_neg", new Date(-1700000000123).toUTCString());` },
      { id: "utc_single_digit_day", code: `console.log("utc_single_digit_day", new Date(Date.UTC(2024, 2, 3)).toUTCString());` },
      { id: "json_epoch", code: `console.log("json_epoch", new Date(0).toJSON());` },
      { id: "json_invalid", code: `console.log("json_invalid", new Date("nope").toJSON());` },
    ],
  },
  {
    id: "strings_local",
    timezones: TZ_ALL,
    cases: [
      { id: "str_epoch", code: `console.log("str_epoch", new Date(0).toString());` },
      { id: "str_modern", code: `console.log("str_modern", new Date(1710074096789).toString());` },
      { id: "str_summer", code: `console.log("str_summer", new Date(Date.UTC(2024, 6, 1, 12)).toString());` },
      { id: "str_neg", code: `console.log("str_neg", new Date(-1700000000123).toString());` },
      { id: "date_str", code: `console.log("date_str", new Date(1710074096789).toDateString());` },
      { id: "date_str_single_digit", code: `console.log("date_str_single_digit", new Date(Date.UTC(2024, 2, 3, 12)).toDateString());` },
      { id: "time_str", code: `console.log("time_str", new Date(1710074096789).toTimeString());` },
      { id: "time_str_summer", code: `console.log("time_str_summer", new Date(Date.UTC(2024, 6, 1, 12)).toTimeString());` },
      { id: "locale_str", code: `console.log("locale_str", new Date(1710074096789).toLocaleString());` },
      { id: "locale_date", code: `console.log("locale_date", new Date(1710074096789).toLocaleDateString());` },
      { id: "locale_time", code: `console.log("locale_time", new Date(1710074096789).toLocaleTimeString());` },
      { id: "locale_midnight", code: `console.log("locale_midnight", new Date(Date.UTC(2024, 2, 10, 0, 5)).toLocaleTimeString());` },
      { id: "locale_noon", code: `console.log("locale_noon", new Date(Date.UTC(2024, 2, 10, 12, 5)).toLocaleTimeString());` },
      { id: "invalid_strings", code: `const x0 = new Date("nope"); console.log("invalid_strings", x0.toString(), x0.toDateString(), x0.toTimeString(), x0.toLocaleString());` },
    ],
  },
  {
    id: "parse_grammar",
    timezones: TZ_ALL,
    cases: [
      { id: "g00", code: `console.log("g00", Date.parse("2024-02-30T00:00:00Z"));` },
      { id: "g01", code: `console.log("g01", Date.parse("2024-02-31T00:00:00Z"));` },
      { id: "g02", code: `console.log("g02", Date.parse("2024-01-32T00:00:00Z"));` },
      { id: "g03", code: `console.log("g03", Date.parse("2024-01-00T00:00:00Z"));` },
      { id: "g04", code: `console.log("g04", Date.parse("2024-02-30"));` },
      { id: "g05", code: `console.log("g05", Date.parse("2024-04-31"));` },
      { id: "g06", code: `console.log("g06", Date.parse("2024-13-01"));` },
      { id: "g07", code: `console.log("g07", Date.parse("2024-00-01"));` },
      { id: "g08", code: `console.log("g08", Date.parse("2024-12-31"));` },
      { id: "g09", code: `console.log("g09", Date.parse(" 2024-03-10T00:00:00Z"));` },
      { id: "g10", code: `console.log("g10", Date.parse("2024-03-10T00:00:00Z "));` },
      { id: "g11", code: `console.log("g11", Date.parse("\\t2024-03-10"));` },
      { id: "g12", code: `console.log("g12", Date.parse("2024-03-10 "));` },
      { id: "g13", code: `console.log("g13", Date.parse("0"));` },
      { id: "g14", code: `console.log("g14", Date.parse("1"));` },
      { id: "g15", code: `console.log("g15", Date.parse("99"));` },
      { id: "g16", code: `console.log("g16", Date.parse("2024"));` },
      { id: "g17", code: `console.log("g17", Date.parse("50"));` },
      { id: "g18", code: `console.log("g18", Date.parse("49"));` },
      { id: "g19", code: `console.log("g19", Date.parse("0000"));` },
      { id: "g20", code: `console.log("g20", Date.parse("12"));` },
      { id: "g21", code: `console.log("g21", Date.parse("0 "));` },
      { id: "g22", code: `console.log("g22", Date.parse("  0  "));` },
      { id: "g23", code: `console.log("g23", Date.parse("Jan 1 99"));` },
      { id: "g24", code: `console.log("g24", Date.parse("March 10, 2024"));` },
      { id: "g25", code: `console.log("g25", Date.parse("10 Mar 2024"));` },
      { id: "g26", code: `console.log("g26", Date.parse("2024 Mar 10"));` },
      { id: "g27", code: `console.log("g27", Date.parse("Mar 2024"));` },
      { id: "g28", code: `console.log("g28", Date.parse("2024-03-10 12:00:00"));` },
      { id: "g29", code: `console.log("g29", Date.parse("1970-01-01T00:00:00.000+00:00"));` },
      { id: "g30", code: `console.log("g30", Date.parse("2024-03-10T12:00:00.5-0300"));` },
      { id: "g31", code: `console.log("g31", Date.parse("2024-03-10T25:00:00Z"));` },
      { id: "g32", code: `console.log("g32", Date.parse("2024-03-10T12:60:00Z"));` },
      { id: "g33", code: `console.log("g33", Date.parse("2024-03-10T12:00:00+24:00"));` },
      { id: "g34", code: `console.log("g34", Date.parse("2024-03-10T-1:00:00Z"));` },
      { id: "g35", code: `console.log("g35", Date.parse("2024-3-10"));` },
      { id: "g36", code: `console.log("g36", Date.parse("20240310"));` },
      { id: "g37", code: `console.log("g37", Date.parse("2024-03-10T12"));` },
      { id: "g38", code: `console.log("g38", Date.parse("T12:00:00Z"));` },
      { id: "g39", code: `console.log("g39", Date.parse("Sun, 10 Mar 2024 00:00:00 GMT"));` },
      { id: "g40", code: `console.log("g40", Date.parse("Sun Mar 10 2024 00:00:00 GMT+0000 (Coordinated Universal Time)"));` },
      { id: "g41", code: `console.log("g41", Date.parse("10/03/2024"));` },
      { id: "g42", code: `console.log("g42", Date.parse("2/29/2024"));` },
      { id: "g43", code: `console.log("g43", Date.parse("2/30/2024"));` },
      { id: "g44", code: `console.log("g44", Date.parse("Feb 29 2023"));` },
      { id: "g45", code: `console.log("g45", Date.parse("Feb 29 2024"));` },
      { id: "g46", code: `console.log("g46", Date.parse("1970-01-01T00:00:00.000Z"));` },
      { id: "g47", code: `console.log("g47", Date.parse("2024-06-30T23:59:60Z"));` },
      { id: "g48", code: `console.log("g48", Date.parse("+275760-09-13T00:00:00.000Z"));` },
      { id: "g49", code: `console.log("g49", Date.parse("-271821-04-20T00:00:00.000Z"));` },
      { id: "g50", code: `console.log("g50", Date.parse("+275760-09-14T00:00:00.000Z"));` },
    ],
  },
  {
    id: "coercion",
    timezones: TZ_UTC,
    cases: [
      { id: "valueof", code: `console.log("valueof", new Date(1234).valueOf());` },
      { id: "unary_plus", code: `const y0 = new Date(1234); console.log("unary_plus", +y0);` },
      { id: "subtract", code: `const y1 = new Date(5000); const y2 = new Date(1000); console.log("subtract", +y1 - +y2);` },
      { id: "compare_lt", code: `const y3 = new Date(1000); const y4 = new Date(5000); console.log("compare_lt", y3 < y4, y4 < y3);` },
      { id: "compare_eq_ms", code: `const y5 = new Date(1000); const y6 = new Date(1000); console.log("compare_eq_ms", y5 <= y6, y5 >= y6);` },
      { id: "template", code: `const y7 = new Date(0); console.log("template", \`\${y7}\`);` },
      { id: "concat", code: `const y8 = new Date(0); console.log("concat", "v=" + y8);` },
      { id: "neg_unary", code: `const z0 = new Date(2500); console.log("neg_unary", -z0);` },
      { id: "mul", code: `const z1 = new Date(4); console.log("mul", +z1 * 3);` },
      { id: "div", code: `const z2 = new Date(9000); console.log("div", +z2 / 3);` },
      { id: "mod", code: `const z3 = new Date(9001); console.log("mod", +z3 % 1000);` },
      { id: "elapsed_idiom", code: `const z4 = new Date("2024-03-10T00:00:00Z"); const z5 = new Date("2024-03-11T06:30:00Z"); console.log("elapsed_idiom", (+z5 - +z4) / 3600000);` },
      { id: "ctor_inline_sub", code: `console.log("ctor_inline_sub", +new Date(5000) - +new Date(1500));` },
      { id: "gt_lt", code: `const z6 = new Date(1); const z7 = new Date(2); console.log("gt_lt", z6 < z7, z6 > z7, z7 >= z6, z6 <= z7);` },
      { id: "string_plus_date", code: `const z8 = new Date(0); console.log("string_plus_date", "at " + z8);` },
      { id: "date_plus_string", code: `const z9 = new Date(0); console.log("date_plus_string", z9 + " end");` },
      { id: "template_mixed", code: `const za = new Date(0); console.log("template_mixed", \`x=\${za}|y\`);` },
      { id: "invalid_valueof", code: `const zb = new Date("nope"); console.log("invalid_valueof", +zb, +zb - 1);` },
      { id: "invalid_string_concat", code: `const zc = new Date("nope"); console.log("invalid_string_concat", "v=" + zc);` },
      { id: "sub_in_function", code: `function diff(a: Date, b: Date): number { return +a - +b; } console.log("sub_in_function", diff(new Date(9), new Date(4)));`, jsCode: `function diff(a, b) { return +a - +b; } console.log("sub_in_function", diff(new Date(9), new Date(4)));` },
      { id: "getters_arith", code: `const zd = new Date(1710074096789); console.log("getters_arith", zd.getTime() + 1, zd.getUTCFullYear() - 1);` },
      { id: "unary_plus_now", code: `const ze = new Date(); console.log("unary_plus_now", +ze > 1700000000000);` },
      { id: "compare_copy", code: `const zf = new Date(1000); const zg = new Date(zf); console.log("compare_copy", zf <= zg, zf >= zg, +zf - +zg);` },
      { id: "iso_length_gt", code: `const zh = new Date(0); console.log("iso_length_gt", zh.toISOString().length > 0, zh.toISOString().length);` },
      { id: "utc_string_length", code: `const zi = new Date(0); console.log("utc_string_length", zi.toUTCString().length);` },
      { id: "method_result_arith", code: `const zj = new Date(1000); console.log("method_result_arith", zj.getTime() * 2, zj.getUTCSeconds() + 1, zj.getTimezoneOffset() * 60);` },
      { id: "nested_paren_sub", code: `const zk = new Date(1000); const zl = new Date(4000); console.log("nested_paren_sub", ((+zl - +zk)) / 1000, (+zl - +zk) % 2000);` },
      { id: "chained_compare", code: `const zm = new Date(1); const zn = new Date(2); const zo = new Date(3); console.log("chained_compare", zm < zn && zn < zo, zo > zm);` },
      { id: "number_add", code: `const y9 = new Date(1000); console.log("number_add", y9.getTime() + 1);` },
    ],
  },
];

const NEGATIVE_CASES: NegativeCompileCase[] = [
  {
    id: "missing_import",
    nativeTsSource: `
      const d = new Date();
      console.log(d.getTime());
    `,
    expectedErrorIncludes: ["[strict]", "native:date"],
  },
  {
    id: "date_call_without_new",
    nativeTsSource: `
      import { Date } from "native:date";
      const d = Date();
      console.log(d);
    `,
    expectedErrorIncludes: ["[strict]", "Date() sem `new`"],
  },
];

const NATIVE_HEADER =
  'import { console } from "native:console";\n' +
  'import { Date } from "native:date";\n' +
  'import "native:string";\n';

const args = process.argv.slice(2);
const groupFilter = args
  .filter((arg) => arg.startsWith("--group="))
  .map((arg) => arg.slice("--group=".length));
const tzFilter = args
  .filter((arg) => arg.startsWith("--tz="))
  .map((arg) => arg.slice("--tz=".length));

function run(command: string, commandArgs: string[], timezone?: string): ExecResult {
  const proc = spawnSync(command, commandArgs, {
    cwd: ROOT,
    encoding: "utf8",
    env: timezone
      ? { ...process.env, TZ: timezone, LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" }
      : process.env,
  });
  return {
    status: proc.status ?? -1,
    output: `${proc.stdout ?? ""}${proc.stderr ?? ""}`,
    command: `${command} ${commandArgs.join(" ")}`.trim(),
  };
}

function normalizeOutput(output: string): string[] {
  return output
    .replaceAll(/\x1b\[[0-9;]*m/g, "")
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0);
}

function indexById(lines: string[]): Map<string, string> {
  const byId = new Map<string, string>();
  for (const line of lines) {
    const id = line.split(" ")[0] ?? "";
    if (!byId.has(id)) byId.set(id, line);
  }
  return byId;
}

function ensureRuntime(name: "node" | "bun"): void {
  const probe = run(name, ["--version"]);
  if (probe.status !== 0) {
    console.error(`[check-date-parity] runtime ausente: ${name}`);
    process.exit(1);
  }
}

const failures: string[] = [];
const knownSeen = new Set<string>();
let comparedCases = 0;

function checkGroup(group: ParityGroup): void {
  const timezones = tzFilter.length
    ? group.timezones.filter((tz) => tzFilter.includes(tz))
    : group.timezones;
  if (timezones.length === 0) return;

  const nativeEntry = join(WORKDIR, `${group.id}.native.ts`);
  const nativeOut = join(WORKDIR, `${group.id}.bin`);
  const hostEntry = join(WORKDIR, `${group.id}.js`);
  writeFileSync(
    nativeEntry,
    NATIVE_HEADER + group.cases.map((c) => c.code).join("\n") + "\n",
    "utf8",
  );
  writeFileSync(
    hostEntry,
    group.cases.map((c) => c.jsCode ?? c.code).join("\n") + "\n",
    "utf8",
  );

  const compile = run("bun", ["run", "cli.ts", "compile", nativeEntry, "-o", nativeOut]);
  if (compile.status !== 0) {
    failures.push(
      `[${group.id}] falha compilando native:date`,
      `comando: ${compile.command}`,
      compile.output.trim(),
    );
    return;
  }

  for (const timezone of timezones) {
    const nativeRun = run(nativeOut, [], timezone);
    const bunRun = run("bun", [hostEntry], timezone);
    const nodeRun = run("node", [hostEntry], timezone);

    if (nativeRun.status !== 0) {
      failures.push(
        `[${group.id}/${timezone}] execução native falhou (${nativeRun.status})`,
        normalizeOutput(nativeRun.output).slice(-4).join(" | "),
      );
      continue;
    }
    if (bunRun.status !== 0) {
      failures.push(
        `[${group.id}/${timezone}] baseline bun falhou (${bunRun.status})`,
        bunRun.output.trim(),
      );
      continue;
    }

    const nativeLines = indexById(normalizeOutput(nativeRun.output));
    const bunLines = indexById(normalizeOutput(bunRun.output));
    const nodeLines =
      nodeRun.status === 0 ? indexById(normalizeOutput(nodeRun.output)) : new Map();

    for (const testCase of group.cases) {
      comparedCases++;
      const key = `${group.id}/${testCase.id}`;
      const nativeLine = nativeLines.get(testCase.id) ?? "<ausente>";
      const bunLine = bunLines.get(testCase.id) ?? "<ausente>";
      const nodeLine = nodeLines.get(testCase.id);
      if (nodeLine !== undefined && nodeLine !== bunLine) {
        console.warn(
          `[check-date-parity] [info] node diverge de bun em ${key}/${timezone}; baseline bloqueante permanece bun`,
        );
      }
      if (nativeLine === bunLine) continue;
      const known = KNOWN_DIVERGENCES[key];
      if (known) {
        knownSeen.add(key);
        continue;
      }
      failures.push(
        `[${key}] divergência em TZ=${timezone}`,
        `  native: ${nativeLine}`,
        `  bun   : ${bunLine}`,
      );
    }
  }

  console.log(`- ${group.id}: ${group.cases.length} casos x ${timezones.length} tz OK`);
}

function checkNegativeCase(testCase: NegativeCompileCase): void {
  const nativeEntry = join(WORKDIR, `${testCase.id}.negative.native.ts`);
  const nativeOut = join(WORKDIR, `${testCase.id}.negative.native.bin`);
  writeFileSync(nativeEntry, testCase.nativeTsSource.trimStart(), "utf8");

  const compile = run("bun", ["run", "cli.ts", "compile", nativeEntry, "-o", nativeOut]);
  if (compile.status === 0) {
    failures.push(`[${testCase.id}] compilação deveria falhar, mas retornou sucesso`);
    return;
  }
  for (const token of testCase.expectedErrorIncludes) {
    if (!compile.output.includes(token)) {
      failures.push(
        `[${testCase.id}] erro de compilação não contém token obrigatório "${token}"`,
      );
      return;
    }
  }
  console.log(`- ${testCase.id}: OK`);
}

function main(): void {
  ensureRuntime("node");
  ensureRuntime("bun");

  const groups = groupFilter.length
    ? GROUPS.filter((group) => groupFilter.includes(group.id))
    : GROUPS;
  if (groups.length === 0) {
    console.error(`[check-date-parity] nenhum grupo casa com --group=${groupFilter.join(",")}`);
    process.exit(1);
  }

  for (const group of groups) checkGroup(group);
  if (groupFilter.length === 0 && tzFilter.length === 0) {
    for (const testCase of NEGATIVE_CASES) checkNegativeCase(testCase);
  }

  rmSync(WORKDIR, { recursive: true, force: true });

  for (const [key, reason] of Object.entries(KNOWN_DIVERGENCES)) {
    if (knownSeen.has(key)) {
      console.log(`- divergência conhecida: ${key} (${reason})`);
    } else if (groupFilter.length === 0 && tzFilter.length === 0) {
      console.log(
        `- divergência conhecida ${key} não apareceu; se o motivo caiu, remova-a de KNOWN_DIVERGENCES`,
      );
    }
  }

  if (failures.length > 0) {
    console.error("[check-date-parity] FALHAS:");
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }

  console.log(`[check-date-parity] SUCESSO — ${comparedCases} comparações`);
}

main();
