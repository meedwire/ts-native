/**
 * The numbers in the text of a date, read as Node (V8) reads them. One reader of tokens serves two grammars: the format
 * of ECMA-262, `[+-YY]YYYY[-MM[-DD]][THH:mm[:ss[.sss]][Z|+-HH:mm]]`, and, from the token where a text leaves it, what
 * engines have always taken (`Nov 8, 2026 10:20 PM GMT-3`, `11/08/2026`, `2026-11-08-03:00`): numbers go to the time or to
 * the day by what is around them, three letters name a month or a zone, `(...)` is a comment, and a word that means
 * nothing is only accepted before the first number.
 */
import { stringCharCodeAt, stringLength } from "native:string";
import { __ntsc_string_byte_at_native, __ntsc_string_byte_length_native } from "native:ts";

const END = 0;
const NUMBER = 1;
/** One of `:` `-` `+` `.` `)`: the value is its code. */
const SYMBOL = 2;
const MONTH = 3;
/** am or pm: the value is the hours to add. */
const HALF_DAY = 4;
/** A zone by name: the value is its hours. */
const ZONE = 5;
/** The letter T. */
const TIME = 6;
const WORD = 7;
const SPACE = 8;
/** A comment, or a character without a meaning (`/`, `,`). */
const OTHER = 9;

const COLON = 58, MINUS = 45, PLUS = 43, DOT = 46;

const WORDS = "janfebmaraprmayjunjulaugsepoctnovdecutcgmtedtestcdtcstmdtmstpdtpst";
const ZONE_HOURS = [0, 0, -4, -5, -5, -6, -6, -7, -7, -8];

// What was read, for the caller: the parts of the date, and the offset in minutes (NaN: the local time of the machine).
export let __ntsc_date_read_year = 0;
export let __ntsc_date_read_month = 0;
export let __ntsc_date_read_day = 0;
export let __ntsc_date_read_hour = 0;
export let __ntsc_date_read_minute = 0;
export let __ntsc_date_read_second = 0;
export let __ntsc_date_read_millisecond = 0;
export let __ntsc_date_read_offset = 0;

// The text, the place after the token at hand, and that token: its kind, its value and how long it is.
let source = "";
let length = 0;
// Only ASCII: a byte is a character, and there is no place to look for.
let narrow = true;
let place = 0;
let kind = END;
let value = 0;
let size = 0;

// The numbers of the day (up to three, in the order of the text), the month by name, and the time (up to four).
let days = 0, day0 = 1, day1 = 1, day2 = 1, monthNamed = 0;
let times = 0, hour = 0, minute = 0, second = 0, millisecond = 0, halfDay = -1;
// The zone: its sign (0: none) and, when they were read, its hours and minutes (-1).
let zoneSign = 0, zoneHour = -1, zoneMinute = -1;

/** The code at `at`, or 0 past the end; NUL ends the text too. */
function codeAt(at: number): number {
  if (at >= length) return 0;
  return narrow ? __ntsc_string_byte_at_native(source, at) : stringCharCodeAt(source, at);
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

/** WhiteSpace and LineTerminator of ECMA-262. */
function isSpace(code: number): boolean {
  if (code < 128) return code === 32 || (code >= 9 && code <= 13);
  return code === 0xa0 || code === 0x1680 || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029 ||
    code === 0x202f || code === 0x205f || code === 0x3000 || code === 0xfeff;
}

function isLetter(code: number): boolean {
  return code >= 65 && !isSpace(code);
}

function lower(code: number): number {
  return code >= 65 && code <= 90 ? code + 32 : code;
}

function readNumber(): void {
  let at = place, out = 0, counted = 0, code = codeAt(at);
  while (isDigit(code)) {
    // Nine digits count, from the first that is not zero; those after them are read and left out.
    if (counted < 9) out = out * 10 + (code - 48);
    if (out > 0) counted += 1;
    at += 1;
    code = codeAt(at);
  }
  kind = NUMBER;
  size = at - place;
  value = out;
  place = at;
}

function readWord(): void {
  const start = place;
  while (isLetter(codeAt(place))) place += 1;
  size = place - start;
  kind = WORD;
  const first = lower(codeAt(start));
  if (size === 1) {
    if (first === 116) kind = TIME;
    else if (first === 122) { kind = ZONE; value = 0; }
    return;
  }
  const next = lower(codeAt(start + 1));
  if (size === 2) {
    if (next === 109 && (first === 97 || first === 112)) { kind = HALF_DAY; value = first === 97 ? 0 : 12; }
    else if (first === 117 && next === 116) { kind = ZONE; value = 0; }
    return;
  }
  const last = lower(codeAt(start + 2));
  for (let at = 0; at < 22; at++) {
    if (__ntsc_string_byte_at_native(WORDS, at * 3) !== first || __ntsc_string_byte_at_native(WORDS, at * 3 + 1) !== next || __ntsc_string_byte_at_native(WORDS, at * 3 + 2) !== last) continue;
    // Only a month may be written in full.
    if (at < 12) { kind = MONTH; value = at + 1; }
    else if (size === 3) { kind = ZONE; value = ZONE_HOURS[at - 12]!; }
    return;
  }
}

/** The next token becomes the one at hand. */
function stepOver(): void {
  const code = codeAt(place);
  if (isDigit(code)) return readNumber();
  if (code === 0) { kind = END; return; }
  if (code === COLON || code === MINUS || code === PLUS || code === DOT || code === 41) {
    kind = SYMBOL;
    value = code;
    place += 1;
    return;
  }
  if (isLetter(code)) return readWord();
  kind = isSpace(code) ? SPACE : OTHER;
  if (code === 40) {
    let depth = 0;
    let inner = code;
    do {
      if (inner === 41) depth -= 1;
      else if (inner === 40) depth += 1;
      place += 1;
      inner = codeAt(place);
    } while (depth > 0 && inner !== 0);
    return;
  }
  place += 1;
  if (kind === SPACE) while (isSpace(codeAt(place))) place += 1;
}

function atSymbol(symbol: number): boolean {
  return kind === SYMBOL && value === symbol;
}

function skipSymbol(symbol: number): boolean {
  if (!atSymbol(symbol)) return false;
  stepOver();
  return true;
}

/** A number of exactly `digits` digits, from `low` to `high`. */
function atNumber(digits: number, low: number, high: number): boolean {
  return kind === NUMBER && size === digits && value >= low && value <= high;
}

function addDay(number: number): boolean {
  if (days === 0) day0 = number;
  else if (days === 1) day1 = number;
  else if (days === 2) day2 = number;
  else return false;
  days += 1;
  return true;
}

function addTime(number: number): boolean {
  if (times === 0) hour = number;
  else if (times === 1) minute = number;
  else if (times === 2) second = number;
  else if (times === 3) millisecond = number;
  else return false;
  times += 1;
  return true;
}

/** The time goes on with this number: what comes after it is `:`-less. */
function timeExpects(number: number): boolean {
  return (times === 1 && number < 60) || (times === 2 && number < 60) || (times === 3 && number < 1000);
}

/** The number at hand as the digits after a point: the first three count. */
function thousandths(): number {
  if (size === 1) return value * 100;
  if (size === 2) return value * 10;
  let digits = size < 9 ? size : 9;
  let out = value;
  while (digits > 3) {
    out = (out - out % 10) / 10;
    digits -= 1;
  }
  return out;
}

function setZone(sign: number, hours: number, minutes: number): void {
  zoneSign = sign;
  zoneHour = hours;
  zoneMinute = minutes;
}

// How the format of ECMA-262 ended: the whole text was in it, no date can be read, or the other grammar goes on.
const WHOLE = 0;
const NONE = 1;
const LEFT = 2;

/** `THH:mm[:ss[.sss]][zone]` up to the end, from the token after the T. */
function readFormatTime(): number {
  if (!atNumber(2, 0, 24)) return NONE;
  const last = value === 24;
  addTime(value);
  stepOver();
  if (!skipSymbol(COLON) || !atNumber(2, 0, last ? 0 : 59)) return NONE;
  addTime(value);
  stepOver();
  if (skipSymbol(COLON)) {
    if (!atNumber(2, 0, last ? 0 : 59)) return NONE;
    addTime(value);
    stepOver();
    if (skipSymbol(DOT)) {
      if (kind !== NUMBER || (last && value > 0)) return NONE;
      addTime(thousandths());
      stepOver();
    }
  }
  if (kind === ZONE && size === 1) {
    setZone(1, 0, 0);
    stepOver();
  } else if (atSymbol(PLUS) || atSymbol(MINUS)) {
    const sign = value === PLUS ? 1 : -1;
    stepOver();
    if (kind === NUMBER && size === 4) {
      const minutes = value % 100;
      if (value > 2359 || minutes > 59) return NONE;
      setZone(sign, (value - minutes) / 100, minutes);
    } else {
      if (!atNumber(2, 0, 23)) return NONE;
      const hours = value;
      stepOver();
      if (!skipSymbol(COLON) || !atNumber(2, 0, 59)) return NONE;
      setZone(sign, hours, value);
    }
    stepOver();
  }
  return kind === END ? WHOLE : NONE;
}

/** The format of ECMA-262. When it does not go on (LEFT), the token at hand is the first that the other grammar reads. */
function readFormat(): number {
  if (atSymbol(PLUS) || atSymbol(MINUS)) {
    // Before any number a sign means nothing to the other grammar.
    const sign = value;
    stepOver();
    if (kind !== NUMBER || size !== 6) return LEFT;
    if (sign === MINUS && value === 0) {
      stepOver();
      return LEFT;
    }
    addDay(sign === MINUS ? -value : value);
  } else if (kind === NUMBER && size === 4) {
    addDay(value);
  } else {
    return LEFT;
  }
  stepOver();
  if (skipSymbol(MINUS)) {
    if (!atNumber(2, 1, 12)) return LEFT;
    addDay(value);
    stepOver();
    if (skipSymbol(MINUS)) {
      if (!atNumber(2, 1, 31)) return LEFT;
      addDay(value);
      stepOver();
    }
  }
  if (kind === TIME) {
    stepOver();
    return readFormatTime();
  }
  if (kind !== END) return LEFT;
  setZone(1, 0, 0);
  return WHOLE;
}

/** A number of the free grammar: of the time, of the zone or of the day. */
function readFreeNumber(): boolean {
  const number = value;
  stepOver();
  if (skipSymbol(COLON)) {
    if (!atSymbol(COLON)) {
      if (!addTime(number)) return false;
      skipSymbol(DOT);
      return true;
    }
    // `10::` has no minutes.
    if (times > 0) return false;
    addTime(number);
    addTime(0);
    stepOver();
    return true;
  }
  if (atSymbol(DOT) && timeExpects(number)) {
    stepOver();
    addTime(number);
    if (kind !== NUMBER) return false;
    // The next part of the time, whichever it is, and the last.
    addTime(thousandths());
    times = 4;
    stepOver();
    return true;
  }
  if (zoneHour >= 0 && zoneMinute < 0 && number < 60) {
    zoneMinute = number;
    return true;
  }
  if (timeExpects(number)) {
    addTime(number);
    times = 4;
    return kind === END || kind === SPACE || (kind === ZONE && size === 1) || atSymbol(PLUS) || atSymbol(MINUS);
  }
  if (!addDay(number)) return false;
  skipSymbol(DOT);
  skipSymbol(MINUS);
  return true;
}

/** `+3`, `-03`, `-0300` or the hours of `-03:00`, from the token after the sign. */
function readFreeOffset(sign: number): boolean {
  let number = 0, digits = 0;
  if (kind === NUMBER) {
    number = value;
    digits = size;
    stepOver();
  }
  if (atSymbol(COLON)) setZone(sign, number, -1);
  else if (digits === 1 || digits === 2) setZone(sign, number, 0);
  else if (digits === 3 || digits === 4) setZone(sign, (number - number % 100) / 100, number % 100);
  else return false;
  return true;
}

/** What engines take beyond the format, from the token at hand up to the end. */
function readFree(): boolean {
  let started = days > 0;
  while (kind !== END) {
    if (kind === NUMBER) {
      started = true;
      if (!readFreeNumber()) return false;
      continue;
    }
    const token = kind, given = value;
    stepOver();
    if (token === HALF_DAY && times > 0) {
      halfDay = given;
    } else if (token === MONTH) {
      monthNamed = given;
      skipSymbol(MINUS);
    } else if (token === ZONE && started) {
      setZone(given < 0 ? -1 : 1, given < 0 ? -given : given, 0);
    } else if (token === HALF_DAY || token === ZONE || token === TIME || token === WORD) {
      // A word without a meaning, only before the numbers and apart from them.
      if (started || kind === NUMBER) return false;
    } else if (token === SYMBOL && (given === PLUS || given === MINUS) && (times > 0 || (zoneHour === 0 && zoneMinute === 0))) {
      if (!readFreeOffset(given === PLUS ? 1 : -1)) return false;
      started = true;
    } else if (token === SYMBOL && started && (given === PLUS || given === MINUS || given === 41)) {
      return false;
    }
  }
  return true;
}

function isDay(number: number): boolean {
  return number >= 1 && number <= 31;
}

/** Which number is the year, the month and the day. One that is missing is 1 (so `Nov 8` is of 2001, as in every engine). */
function composeDay(format: boolean): boolean {
  if (days < 1) return false;
  const yearFirst = !isDay(day0);
  let year = day0, month = day1, day = day2;
  if (monthNamed > 0) {
    month = monthNamed;
    year = yearFirst ? day0 : day1;
    day = yearFirst ? day1 : day0;
  } else if (!format && !yearFirst) {
    year = day2;
    month = day0;
    day = day1;
  }
  if (!format && year >= 0 && year < 100) year += year < 50 ? 2000 : 1900;
  __ntsc_date_read_year = year;
  __ntsc_date_read_month = month - 1;
  __ntsc_date_read_day = day;
  return month >= 1 && month <= 12 && isDay(day);
}

function composeTime(): boolean {
  if (halfDay >= 0) {
    if (hour > 12) return false;
    hour = hour % 12 + halfDay;
  }
  __ntsc_date_read_hour = hour;
  __ntsc_date_read_minute = minute;
  __ntsc_date_read_second = second;
  __ntsc_date_read_millisecond = millisecond;
  if (hour === 24) return minute === 0 && second === 0 && millisecond === 0;
  return hour < 24 && minute < 60 && second < 60 && millisecond < 1000;
}

/** Reads `text` into the __ntsc_date_read_ values; false when it is not a date. */
export function __ntsc_date_read(text: string): boolean {
  source = text;
  length = stringLength(text);
  narrow = length === __ntsc_string_byte_length_native(text);
  place = 0;
  days = 0;
  day0 = 1;
  day1 = 1;
  day2 = 1;
  monthNamed = 0;
  times = 0;
  hour = 0;
  minute = 0;
  second = 0;
  millisecond = 0;
  halfDay = -1;
  setZone(0, -1, -1);
  stepOver();
  const format = readFormat();
  if (format === NONE || (format === LEFT && !readFree())) return false;
  if (!composeDay(format === WHOLE) || !composeTime()) return false;
  __ntsc_date_read_offset = zoneSign === 0 ? NaN : zoneSign * ((zoneHour < 0 ? 0 : zoneHour) * 60 + (zoneMinute < 0 ? 0 : zoneMinute));
  return true;
}
