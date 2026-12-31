// The calendar of <input type="date"> and the clock of <input type="time">: a civil day is one number, the days since 1970-01-01, and a time of
// day is the minutes since midnight. No time zone and no object for a day: the same month is the same everywhere.

/** No day, or no time: what a text that is not one reads as. */
export const NO_DAY = -100000000, NO_TIME = -1;
/** The years a date field takes: what HTML writes with four to six digits, up to the last one of Chrome. */
export const FIRST_YEAR = 1, LAST_YEAR = 275760;

/** The day of a date; `month` and `day` from 1. A day past the end of its month is one of the next. */
export function dayNumber(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year, era = Math.floor(y / 400), yoe = y - era * 400;
  const doy = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
  return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468;
}
/** The date of a day, as `year * 10000 + month * 100 + day`. */
export function dateOf(day: number): number {
  const z = day + 719468, era = Math.floor(z / 146097), doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)), mp = Math.floor((5 * doy + 2) / 153);
  const month = mp < 10 ? mp + 3 : mp - 9, year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  return year * 10000 + month * 100 + doy - Math.floor((153 * mp + 2) / 5) + 1;
}
export const yearOf = (day: number): number => Math.floor(dateOf(day) / 10000);
export const monthOf = (day: number): number => Math.floor(dateOf(day) / 100) % 100;
export const dayOfMonth = (day: number): number => dateOf(day) % 100;
/** 0 is Sunday. */
export function weekdayOf(day: number): number { return ((day + 4) % 7 + 7) % 7; }
export function daysInMonth(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}
/** The same day `months` later or earlier; the last day of a month that has no such day. */
export function addMonths(day: number, months: number): number {
  const date = dateOf(day), total = Math.floor(date / 10000) * 12 + Math.floor(date / 100) % 100 - 1 + months;
  const year = Math.floor(total / 12), month = total - year * 12 + 1;
  return dayNumber(year, month, Math.min(date % 100, daysInMonth(year, month)));
}

// The number written in `text` from `from` to `to`, only digits; -1 when it is not one.
function digits(text: string, from: number, to: number): number {
  if (to <= from || to > text.length) return -1;
  let out = 0;
  for (let i = from; i < to; i++) {
    const d = text.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return -1;
    out = out * 10 + d;
  }
  return out;
}
/** A date as HTML writes it, `2026-12-31`; `NO_DAY` for anything else, a day that its month does not have included. */
export function parseDay(text: string): number {
  const dash = text.indexOf("-");
  if (dash < 4 || text.length !== dash + 6 || text.charCodeAt(dash + 3) !== 45) return NO_DAY;
  const year = digits(text, 0, dash), month = digits(text, dash + 1, dash + 3), day = digits(text, dash + 4, dash + 6);
  return year < FIRST_YEAR || year > LAST_YEAR || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month) ? NO_DAY : dayNumber(year, month, day);
}
export function padded(value: number, width: number): string {
  let text = "" + value;
  while (text.length < width) text = "0" + text;
  return text;
}
export function dayText(day: number): string {
  const date = dateOf(day);
  return `${padded(Math.floor(date / 10000), 4)}-${padded(Math.floor(date / 100) % 100, 2)}-${padded(date % 100, 2)}`;
}
/** A time as HTML writes it, `23:59`, with seconds or not; the minutes since midnight, or `NO_TIME`. */
export function parseTime(text: string): number {
  if (text.length !== 5 && (text.length < 8 || text.charCodeAt(5) !== 58 || digits(text, 6, 8) < 0 || digits(text, 6, 8) > 59)) return NO_TIME;
  if (text.length > 8 && (text.charCodeAt(8) !== 46 || text.length > 12 || digits(text, 9, text.length) < 0)) return NO_TIME;
  const hour = digits(text, 0, 2), minute = digits(text, 3, 5);
  return text.charCodeAt(2) !== 58 || hour < 0 || hour > 23 || minute < 0 || minute > 59 ? NO_TIME : hour * 60 + minute;
}
export function timeText(minutes: number): string { return `${padded(Math.floor(minutes / 60), 2)}:${padded(minutes % 60, 2)}`; }
