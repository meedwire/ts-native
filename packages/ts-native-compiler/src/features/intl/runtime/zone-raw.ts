/**
 * The clock of a zone from its file (TZif, RFC 9636), on machine words: the moments in which the clock changed, in order, and after the last one the rule at
 * the end of the file (`EST5EDT,M3.2.0,M11.1.0`). The file stays in memory as it is, and an answer is a search in it: nothing is kept from one to the next.
 */
import { abi, foreign, type i32, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";

"use raw";

const zoneC = foreign.lib("c");
const zoneMalloc = zoneC.fn<(size: usize) => ptr>("malloc");
const zoneRealloc = zoneC.fn<(address: ptr, size: usize) => ptr>("realloc");
const zoneFree = zoneC.fn<(address: ptr) => void>("free");
const zoneOpen = zoneC.fn<(path: ptr, mode: ptr) => ptr>("fopen");
const zoneSeek = zoneC.fn<(file: ptr, to: i32, from: i32) => i32>("fseek");
const zoneRead = zoneC.fn<(to: ptr, one: usize, count: usize, file: ptr) => usize>("fread");
const zoneClose = zoneC.fn<(file: ptr) => i32>("fclose");

const FILE_MOST = 65536;
const HEADER = 44;
const DAY = 86400;
/** The days count from the 1st of March of the year -320000, as in `date-raw.ts`, so every moment of a `Date` is a number without sign. */
const EPOCH_DAY = 117597068;
const EPOCH = 10160386675200;

/** The `length` bytes (0: up to the end) from `from` of the file at a path of `size` bytes, in memory that stays, with a zero after them; 0 without them. */
export function ntsc_intl_zone_file(path: ptr, size: i32, from: i32, length: i32): ptr {
  const most = length === 0 ? FILE_MOST : length, room = zoneMalloc(most + size + 8);
  if (room === 0) return 0;
  let at = 0;
  while (at < size) {
    mem.writeU8(room, at, mem.readU8(path, at));
    at = at + 1;
  }
  mem.writeU8(room, size, 0);
  // "rb", after the path.
  mem.writeU8(room, size + 1, 114);
  mem.writeU8(room, size + 2, 98);
  mem.writeU8(room, size + 3, 0);
  const file = zoneOpen(room, room + size + 1);
  let read = 0;
  if (file !== 0) {
    if (from === 0 || zoneSeek(file, from, 0) === 0) read = zoneRead(room, 1, most, file);
    zoneClose(file);
  }
  if (read === 0 || read < length) {
    zoneFree(room);
    return 0;
  }
  mem.writeU8(room, read, 0);
  return zoneRealloc(room, read + 1);
}
abi.c(ntsc_intl_zone_file);

function big(at: number): number {
  return (mem.readU8(at, 0) << 24) | (mem.readU8(at, 1) << 16) | (mem.readU8(at, 2) << 8) | mem.readU8(at, 3);
}

/** Where the part of 64 bits of the file starts, or 0 when it is not of a zone or has none (a file made before 2005). */
export function ntsc_intl_zone_table(file: ptr): ptr {
  if (file === 0 || big(file) !== 0x545a6966 || mem.readU8(file, 4) < 50) return 0;
  return file + HEADER + big(file + 32) * 5 + big(file + 36) * 6 + big(file + 40) + big(file + 28) * 8 + big(file + 24) + big(file + 20);
}
abi.c(ntsc_intl_zone_table);

/** What a name is: the seconds of `+05:30`, `-0300` or `+07`; 100000 for `Area/City`, as the base writes it; 100001 for what no zone can be. */
export function ntsc_intl_zone_named(name: ptr, size: i32): i32 {
  const first = mem.readU8(name, 0);
  let at = 1, value = 0, byte = 0;
  if (size > 0 && (first === 43 || first === 45)) {
    if (size !== 3 && size !== 5 && (size !== 6 || mem.readU8(name, 3) !== 58)) return 100001;
    while (at < size) {
      byte = mem.readU8(name, at);
      if (size !== 6 || at !== 3) {
        if (byte < 48 || byte > 57) return 100001;
        value = value * 10 + byte - 48;
      }
      at = at + 1;
    }
    if (size === 3) value = value * 100;
    const minutes = value % 100, hours = (value - minutes) / 100;
    if (hours > 23 || minutes > 59) return 100001;
    value = (hours * 60 + minutes) * 60;
    return first === 45 ? 0 - value : value;
  }
  // The name goes to the system as part of a path, so it has nothing but its own letters.
  if (size === 0 || size > 64 || first < 65 || first > 90) return 100001;
  while (at < size) {
    byte = mem.readU8(name, at);
    const letter = byte | 32;
    if ((letter < 97 || letter > 122) && (byte < 47 || byte > 57) && byte !== 95 && byte !== 45 && byte !== 43) return 100001;
    at = at + 1;
  }
  return 100000;
}
abi.c(ntsc_intl_zone_named);

/** Whether a byte is a digit. */
function isDigit(at: number): number {
  const byte = mem.readU8(at, 0);
  return byte > 47 && byte < 58 ? 1 : 0;
}
function afterDigits(from: number): number {
  let at = from;
  while (isDigit(at) === 1) at = at + 1;
  return at;
}
function digitsAt(from: number): number {
  let at = from, value = 0;
  while (isDigit(at) === 1) {
    value = value * 10 + mem.readU8(at, 0) - 48;
    at = at + 1;
  }
  return value;
}

/** After the name of a clock in the rule: letters, or anything between `<` and `>`. */
function afterName(from: number): number {
  let at = from;
  if (mem.readU8(at, 0) === 60) {
    while (mem.readU8(at, 0) !== 62) at = at + 1;
    return at + 1;
  }
  while ((mem.readU8(at, 0) | 32) > 96) at = at + 1;
  return at;
}
/** After `-3`, `5:30` or `26:00:00`. */
function afterClock(from: number): number {
  let at = from;
  while (mem.readU8(at, 0) === 43 || mem.readU8(at, 0) === 45 || mem.readU8(at, 0) === 58 || isDigit(at) === 1) at = at + 1;
  return at;
}
/** Its seconds. A word goes around, so a negative one is right in a sum. */
function clockAt(from: number): number {
  const sign = mem.readU8(from, 0);
  let at = sign === 43 || sign === 45 ? from + 1 : from, unit = 3600, value = 0;
  while (unit > 0) {
    value = value + digitsAt(at) * unit;
    at = afterDigits(at);
    unit = mem.readU8(at, 0) !== 58 ? 0 : unit === 3600 ? 60 : 1;
    at = at + 1;
  }
  return sign === 45 ? 0 - value : value;
}

/** The 1st of March of a year, and whether it has a 29th of February. */
function marchOf(year: number): number {
  return year * 365 + (year / 4 | 0) - (year / 100 | 0) + (year / 400 | 0);
}
function isLeap(year: number): number {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 1 : 0;
}
/** The 1st of January of a year. */
function startOf(year: number): number {
  return marchOf(year - 1) + 306;
}

/** The moment of a change of clock in a year, in the clock of the place: `M10.5.0/3` (month, week, day), `J60` or `59` (day of the year). */
function changeAt(from: number, year: number): number {
  const letter = mem.readU8(from, 0);
  let at = letter === 77 || letter === 74 ? from + 1 : from, day = startOf(year);
  const first = digitsAt(at);
  at = afterDigits(at);
  if (letter !== 77) day = day + first - (letter === 74 && (first < 60 || isLeap(year) === 0) ? 1 : 0);
  else {
    const week = digitsAt(at + 1);
    at = afterDigits(at + 1) + 1;
    // The months from March on repeat their days: 153 in each five.
    const start = first > 2 ? marchOf(year) + ((153 * (first - 3) + 2) / 5 | 0) : first === 2 ? day + 31 : day;
    const end = first > 2 ? marchOf(year) + ((153 * (first - 2) + 2) / 5 | 0) : first === 2 ? marchOf(year) : day + 31;
    day = start + (digitsAt(at) + 7 - (start + 3) % 7) % 7 + (week - 1) * 7;
    // February is before March 1st, and the end of a year is the start of the next one.
    while (day >= (first === 12 ? start + 31 : end)) day = day - 7;
    at = afterDigits(at);
  }
  return day * DAY + (mem.readU8(at, 0) === 47 ? clockAt(at + 1) : 7200);
}

/** The offset by the rule at `rule`, for the moment `now`. */
function byRule(rule: number, now: number): number {
  let at = afterName(rule);
  const usual = 0 - clockAt(at);
  at = afterClock(at);
  if (mem.readU8(at, 0) === 10) return usual;
  at = afterName(at);
  const summer = mem.readU8(at, 0) === 44 ? usual + 3600 : 0 - clockAt(at);
  while (mem.readU8(at, 0) !== 44) at = at + 1;
  const start = at + 1;
  at = start;
  while (mem.readU8(at, 0) !== 44) at = at + 1;
  // The year of the place: the one of the day, corrected by its 1st of January.
  const day = (now + usual) / DAY | 0;
  let year = day / 365 | 0;
  while (startOf(year) > day) year = year - 1;
  const from = changeAt(start, year) - usual, until = changeAt(at + 1, year) - summer;
  if (from < until) return now >= from && now < until ? summer : usual;
  return now >= until && now < from ? usual : summer;
}

/** How many seconds the clock of the zone at `table` is ahead of UTC, `clock` seconds after the start of the day `days` from 1970. */
export function ntsc_intl_zone_offset(table: ptr, days: i32, clock: i32): i32 {
  const now = (days + EPOCH_DAY) * DAY + clock, count = big(table + 32), times = table + HEADER, kinds = times + count * 8;
  let low = 0, high = count;
  while (low < high) {
    const middle = (low + high) >> 1, word = big(times + middle * 8);
    // A moment before every `Date` is the first of all.
    const moment = word > 0x7fffffff && word < 0xfffff800 ? 0 : (word << 32) + big(times + middle * 8 + 4) + EPOCH;
    if (moment <= now) low = middle + 1;
    else high = middle;
  }
  const types = kinds + count;
  if (low === count) {
    const rule = types + big(table + 36) * 6 + big(table + 40) + big(table + 28) * 12 + big(table + 24) + big(table + 20) + 1;
    if (mem.readU8(rule, 0) !== 10 && mem.readU8(rule, 0) !== 0) return byRule(rule, now);
  }
  // Before the first moment the clock is the first kind.
  const offset = big(types + (low === 0 ? 0 : mem.readU8(kinds, low - 1)) * 6);
  return offset > 0x7fffffff ? offset - 0x100000000 : offset;
}
abi.c(ntsc_intl_zone_offset);
