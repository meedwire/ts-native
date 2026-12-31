/**
 * `string.localeCompare` in the root order of Unicode (UTS #10), which is the one of Portuguese and of English, with the levels of `sensitivity`
 * and with `numeric`. The table is made by scripts/generate/unicode-collation.ts, which explains it.
 *
 * Two texts of Latin-1 are compared where they are, letter by letter, with 512 bytes of table. Any other text is decomposed from the last place where
 * nothing before matters, and each letter becomes weights of `rank * 512 + style`, compared one level at a time (`collate-raw.ts`).
 */
import { foreign, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_string_byte_length_native, __ntsc_string_data_address_native } from "native:ts";
import { __ntsc_unicode_decompose, __ntsc_unicode_items, __ntsc_unicode_items_done, __ntsc_unicode_items_room, __ntsc_unicode_room } from "./canonical.ts";
import "./collate-raw.ts";
import { __NTSC_COLLATION_HAN, __NTSC_COLLATION_LATIN, __NTSC_COLLATION_WEIGHTS } from "./unicode-collation.ts";

const __ntsc_collate_c = foreign.lib("c");
const __ntsc_collate_table_bytes = __ntsc_collate_c.fn<(packed: ptr) => i32>("ntsc_collate_table_bytes");
const __ntsc_collate_lay_out = __ntsc_collate_c.fn<(packed: ptr, table: ptr) => void>("ntsc_collate_lay_out");
const __ntsc_collate_lay_han = __ntsc_collate_c.fn<(packed: ptr, room: ptr, starts: ptr, table: ptr) => void>("ntsc_collate_lay_han");
const __ntsc_collate_lay = __ntsc_collate_c.fn<(items: ptr, first: i32, end: i32, from: i32, limit: i32, table: ptr) => i32>("ntsc_collate_lay");
export const __ntsc_collate_level = __ntsc_collate_c.fn<(one: ptr, oneEnd: ptr, two: ptr, twoEnd: ptr, level: i32, table: ptr) => i32>("ntsc_collate_level");
export const __ntsc_collate_same = __ntsc_collate_c.fn<(one: ptr, two: ptr, bytes: i32) => i32>("ntsc_collate_same");
export const __ntsc_collate_first = __ntsc_collate_c.fn<(text: ptr, same: i32, mode: i32) => i32>("ntsc_collate_first");
const __ntsc_collate_simple = __ntsc_collate_c.fn<(one: ptr, oneEnd: ptr, two: ptr, twoEnd: ptr, ranks: ptr, mode: i32) => i32>("ntsc_collate_simple");
export const __ntsc_collate_start = __ntsc_collate_c.fn<(text: ptr, same: i32, mode: i32) => i32>("ntsc_collate_start");

/** What `mode` compares after the letters (`sensitivity`): 0 nothing, 1 accents, 2 case, 3 accents and then every other difference; `numeric` adds 4. */
const __NTSC_COLLATE_NUMERIC = 4;
/** An answer of `collate-raw.ts` that is not one yet; 0 is the same, 1 is before and 2 is after. */
export const __NTSC_COLLATE_UNKNOWN = 3;
/** Where the table says whether numbers count. */
export const __NTSC_COLLATE_IS_NUMERIC = 52;
/** Where the table says how many Han characters there are. */
const __NTSC_COLLATE_HAN_SIZE = 48;
/** The most weights that one step writes, which `ntsc_collate_lay` knows: a number of 254 digits. */
const __NTSC_COLLATE_MOST = 300;

let __ntsc_collate_room = "";
let __ntsc_collate_han_room = "";

export function __ntsc_collate_table(): number {
  if (__ntsc_collate_room === "") {
    const packed = __ntsc_string_data_address_native(__NTSC_COLLATION_WEIGHTS), room = __ntsc_unicode_room(__ntsc_collate_table_bytes(packed));
    __ntsc_collate_lay_out(packed, __ntsc_string_data_address_native(room));
    __ntsc_collate_room = room;
  }
  return __ntsc_string_data_address_native(__ntsc_collate_room);
}

/** Lays out the order of the Han characters, 400 KB that only a program that compares two of them has. */
export function __ntsc_collate_make_han(table: number): void {
  const room = __ntsc_unicode_room(mem.readU32(table, __NTSC_COLLATE_HAN_SIZE) * 4), starts = __ntsc_unicode_room(64);
  __ntsc_collate_lay_han(__ntsc_string_data_address_native(__NTSC_COLLATION_HAN), __ntsc_string_data_address_native(room), __ntsc_string_data_address_native(starts), table);
  __ntsc_collate_han_room = room;
}

/** Writes the weights of the items from `first` to `end` after the first `from` numbers. */
export function __ntsc_collate_weigh(first: number, end: number, from: number, table: number): number {
  let at = first, to = from;
  while (at < end) {
    const limit = __ntsc_unicode_items_room(to, to + (end - at) + __NTSC_COLLATE_MOST), items = __ntsc_unicode_items();
    to = __ntsc_collate_lay(items, at, end, to, limit, table);
    at = mem.readU32(items, -12);
  }
  return to;
}

/** The comparison by the whole table, without the first `skip` bytes of both. */
function __ntsc_collate_full(value: string, other: string, skip: number, mode: number): number {
  const table = __ntsc_collate_table(), level = mode & 3;
  mem.writeU32(table, __NTSC_COLLATE_IS_NUMERIC, mode >= __NTSC_COLLATE_NUMERIC ? 1 : 0);
  // The number between the two texts is the letter U+0000, so no mark of the second one goes to the first.
  const one = __ntsc_unicode_decompose(value, skip, 0, 0);
  __ntsc_unicode_items_room(one, one + 1);
  mem.writeU32(__ntsc_unicode_items(), one * 4, 0);
  const two = __ntsc_unicode_decompose(other, skip, 0, one + 1);
  const oneEnd = __ntsc_collate_weigh(0, one, two, table), twoEnd = __ntsc_collate_weigh(one + 1, two, oneEnd, table);
  const items = __ntsc_unicode_items(), left = items + two * 4, right = items + oneEnd * 4, end = items + twoEnd * 4;
  let answer = __ntsc_collate_level(left, right, right, end, 0, table);
  if (answer === __NTSC_COLLATE_UNKNOWN) {
    __ntsc_collate_make_han(table);
    answer = __ntsc_collate_level(left, right, right, end, 0, table);
  }
  if (answer === 0 && level % 2 === 1) answer = __ntsc_collate_level(left, right, right, end, 1, table);
  if (answer === 0 && level >= 2) answer = __ntsc_collate_level(left, right, right, end, level, table);
  __ntsc_unicode_items_done();
  return answer === 0 ? 0 : answer * 2 - 3;
}

export function __ntsc_string_locale_compare(value: string, other: string, mode: number): number {
  const one = __ntsc_string_data_address_native(value), two = __ntsc_string_data_address_native(other);
  const oneSize = __ntsc_string_byte_length_native(value), twoSize = __ntsc_string_byte_length_native(other);
  const same = __ntsc_collate_same(one, two, oneSize < twoSize ? oneSize : twoSize);
  if (same === oneSize && same === twoSize) return 0;
  // The text that is not over has the byte that says where its letter starts.
  const from = __ntsc_collate_first(same < oneSize ? one : two, same, mode);
  if (from !== 0) {
    const answer = __ntsc_collate_simple(one + from - 1, one + oneSize, two + from - 1, two + twoSize, __ntsc_string_data_address_native(__NTSC_COLLATION_LATIN), mode);
    if (answer !== __NTSC_COLLATE_UNKNOWN) return answer === 0 ? 0 : answer * 2 - 3;
  }
  return __ntsc_collate_full(value, other, __ntsc_collate_start(one, same, mode), mode);
}
