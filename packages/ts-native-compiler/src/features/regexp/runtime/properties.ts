/**
 * `\p{…}` and `\P{…}`: the general categories and Extended_Pictographic. This module and its table are in the program only when a regular expression
 * of it can have one (`../properties.ts`); `index.ts` has the two places that it fills.
 *
 * A property is a set of categories, a bit for each one, or of pictures, and a negated one is the other bits. It goes in the ranges of a class as the
 * pair of the categories and `-1 - pictures`, where 1 is Extended_Pictographic and 2 is what is not.
 */
import { foreign, type i32, type ptr } from "native:ffi";
import { __ntsc_array_push_native, __ntsc_string_data_address_native, __ntsc_string_from_bytes_native } from "native:ts";
import { __ntsc_re_syntax_error, __ntsc_re_use_properties, type __NtscRegExpParser } from "./index.ts";
import "./properties-raw.ts";
import { __NTSC_RE_CATEGORY_NAMES } from "./property-names.ts";
import { __NTSC_UNICODE_PROPERTIES } from "./unicode-properties.ts";

const __ntsc_re_c = foreign.lib("c");
const __ntsc_re_table_bytes = __ntsc_re_c.fn<(packed: ptr) => i32>("ntsc_regexp_table_bytes");
const __ntsc_re_lay_out = __ntsc_re_c.fn<(packed: ptr, table: ptr) => void>("ntsc_regexp_lay_out");
const __ntsc_re_has = __ntsc_re_c.fn<(table: ptr, code: i32, mask: i32, pictures: i32, fold: i32) => i32>("ntsc_regexp_has");

const __NTSC_RE_EVERY_CATEGORY = 0x3fffffff;
/** The categories of each group, in the order of the names. */
const __NTSC_RE_GROUPS = [0x1f, 0x7, 0xe0, 0x700, 0x3f800, 0x3c0000, 0x1c00000, 0x3e000000];

let __ntsc_re_table = "";

/** The categories that `name` says, or 0. */
function __ntsc_re_mask(name: string): number {
  let line = 0, start = 0, at = 0;
  while (at <= __NTSC_RE_CATEGORY_NAMES.byteLength) {
    const byte = at < __NTSC_RE_CATEGORY_NAMES.byteLength ? __NTSC_RE_CATEGORY_NAMES.byteAt(at) : 10;
    if (byte === 10 || byte === 32) {
      if (at - start === name.byteLength && __NTSC_RE_CATEGORY_NAMES.slice(start, at) === name) {
        return line < __NTSC_RE_GROUPS.length ? __NTSC_RE_GROUPS[line]! : 1 << (line - __NTSC_RE_GROUPS.length);
      }
      start = at + 1;
      if (byte === 10) line += 1;
    }
    at += 1;
  }
  return 0;
}

/** Reads what comes after `\p`, or `\P` when `negated`, into `ranges`. */
function __ntsc_re_read_property(parser: __NtscRegExpParser, ranges: number[], negated: boolean, inClass: boolean): void {
  const named = parser.peek() === 123;
  parser.position += 1;
  const name = named ? parser.textUntil(125) : "";
  const isPicture = name === "Extended_Pictographic" || name === "ExtPict";
  const mask = isPicture ? 0 : __ntsc_re_mask(name.startsWith("gc=") ? name.slice(3) : name.startsWith("General_Category=") ? name.slice(17) : name);
  if (parser.position > parser.codes.length || (!isPicture && mask === 0)) {
    throw __ntsc_re_syntax_error(parser.source, "Invalid property name, or one that is not supported yet");
  }
  if (inClass && parser.peek() === 45 && parser.position + 1 < parser.codes.length && parser.codes[parser.position + 1] !== 93) {
    throw __ntsc_re_syntax_error(parser.source, "Invalid character class");
  }
  __ntsc_array_push_native(ranges, isPicture || !negated ? mask : __NTSC_RE_EVERY_CATEGORY - mask);
  __ntsc_array_push_native(ranges, isPicture ? (negated ? -3 : -2) : -1);
}

function __ntsc_re_has_property(ranges: number[], code: number, ignoreCase: boolean): boolean {
  let mask = 0, pictures = 0, index = 1;
  while (index < ranges.length) {
    const last = ranges[index]!;
    if (last < 0) {
      mask = mask | ranges[index - 1]!;
      pictures = pictures | (-1 - last);
    }
    index += 2;
  }
  if (mask + pictures === 0) return false;
  if (__ntsc_re_table === "") {
    const packed = __ntsc_string_data_address_native(__NTSC_UNICODE_PROPERTIES), table = __ntsc_string_from_bytes_native(0, __ntsc_re_table_bytes(packed));
    __ntsc_re_lay_out(packed, __ntsc_string_data_address_native(table));
    __ntsc_re_table = table;
  }
  return __ntsc_re_has(__ntsc_string_data_address_native(__ntsc_re_table), code, mask, pictures, ignoreCase ? 1 : 0) !== 0;
}

__ntsc_re_use_properties(__ntsc_re_read_property, __ntsc_re_has_property);
