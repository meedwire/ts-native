/**
 * The order of Spanish: the one of `localeCompare`, with the same two ways, where ñ is a letter after n and not an n with a mark. In the short way, for two texts
 * of Latin-1, it has a rank of its own. In the other one it becomes an n and U+FFFF, which the order of Unicode puts after every letter, so it is after any word with n.
 */
import { foreign, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_string_byte_length_native, __ntsc_string_data_address_native } from "native:ts";
import { __ntsc_unicode_decompose, __ntsc_unicode_items, __ntsc_unicode_items_done, __ntsc_unicode_items_room, __ntsc_unicode_room } from "../../string/runtime/canonical.ts";
import {
  __NTSC_COLLATE_IS_NUMERIC, __NTSC_COLLATE_UNKNOWN, __ntsc_collate_first, __ntsc_collate_level, __ntsc_collate_make_han, __ntsc_collate_same, __ntsc_collate_start,
  __ntsc_collate_table, __ntsc_collate_weigh,
} from "../../string/runtime/collate.ts";
import { __NTSC_COLLATION_LATIN } from "../../string/runtime/unicode-collation.ts";
import "./spanish-raw.ts";

const __ntsc_intl_c = foreign.lib("c");
const __ntsc_intl_spanish_ranks = __ntsc_intl_c.fn<(ranks: ptr, to: ptr) => void>("ntsc_intl_spanish_ranks");
const __ntsc_intl_spanish_simple =
  __ntsc_intl_c.fn<(one: ptr, oneEnd: ptr, two: ptr, twoEnd: ptr, ranks: ptr, mode: i32) => i32>("ntsc_intl_spanish_simple");
const __ntsc_intl_enye = __ntsc_intl_c.fn<(items: ptr, first: i32, end: i32) => void>("ntsc_intl_enye");

/** The ranks and marks of Latin-1, 512 bytes made on the first comparison. */
let __ntsc_intl_spanish_latin = "", __ntsc_intl_spanish_ready = false;

export function __ntsc_intl_spanish_compare(value: string, other: string, mode: number): number {
  if (!__ntsc_intl_spanish_ready) {
    __ntsc_intl_spanish_ready = true;
    __ntsc_intl_spanish_latin = __ntsc_unicode_room(512);
    __ntsc_intl_spanish_ranks(__ntsc_string_data_address_native(__NTSC_COLLATION_LATIN), __ntsc_string_data_address_native(__ntsc_intl_spanish_latin));
  }
  const one = __ntsc_string_data_address_native(value), two = __ntsc_string_data_address_native(other);
  const oneSize = __ntsc_string_byte_length_native(value), twoSize = __ntsc_string_byte_length_native(other);
  const same = __ntsc_collate_same(one, two, oneSize < twoSize ? oneSize : twoSize);
  if (same === oneSize && same === twoSize) return 0;
  const from = __ntsc_collate_first(same < oneSize ? one : two, same, mode);
  if (from !== 0) {
    const answer = __ntsc_intl_spanish_simple(one + from - 1, one + oneSize, two + from - 1, two + twoSize, __ntsc_string_data_address_native(__ntsc_intl_spanish_latin), mode);
    if (answer !== __NTSC_COLLATE_UNKNOWN) return answer === 0 ? 0 : answer * 2 - 3;
  }
  const skip = __ntsc_collate_start(one, same, mode);
  const table = __ntsc_collate_table(), level = mode & 3;
  mem.writeU32(table, __NTSC_COLLATE_IS_NUMERIC, mode > 3 ? 1 : 0);
  // As in `collate.ts`, a number of U+0000 goes between the two texts.
  const middle = __ntsc_unicode_decompose(value, skip, 0, 0);
  __ntsc_unicode_items_room(middle, middle + 1);
  mem.writeU32(__ntsc_unicode_items(), middle * 4, 0);
  const last = __ntsc_unicode_decompose(other, skip, 0, middle + 1);
  __ntsc_intl_enye(__ntsc_unicode_items(), 0, last);
  const middleEnd = __ntsc_collate_weigh(0, middle, last, table), lastEnd = __ntsc_collate_weigh(middle + 1, last, middleEnd, table);
  const items = __ntsc_unicode_items(), left = items + last * 4, right = items + middleEnd * 4, end = items + lastEnd * 4;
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
