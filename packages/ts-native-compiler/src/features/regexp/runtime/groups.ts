/**
 * `m.groups`, woven only into a program that reads it. A match with names keeps its `indices` (also without the flag d, which then are not given), and
 * these keep, in the same word of theirs, a list with the groups and whether the program asked for the pairs. `m.index` and `m.indices` are then read here.
 */
import { __ntsc_array_push_native, __ntsc_json_plain_set_property_api, __ntsc_mem_value_address_native } from "native:ts";
import { mem } from "native:mem";
import { __ntsc_re_indices, __NTSC_RE_LIST_FLAGS, type __ntsc_RegExp } from "./index.ts";

/** The list that LIST keeps, or undefined where it keeps nothing or a number. */
function __ntsc_re_kept_list<T>(list: unknown[]): T[] | undefined {
  const kept = mem.readUsize(__ntsc_mem_value_address_native(list), __NTSC_RE_LIST_FLAGS);
  if (kept % 8 !== 0 || kept === 0) return undefined;
  // The address becomes a value where a list keeps its elements.
  const out: (T[] | undefined)[] = [undefined];
  mem.writeUsize(mem.readUsize(__ntsc_mem_value_address_native(out), 40), 0, kept);
  return out[0];
}

export function __ntsc_re_groups_keep(regexp: __ntsc_RegExp, match: (string | undefined)[], captures: number[], offsets: number[]): void {
  const names = regexp.__ntsc_names;
  if (names.length === 0) return;
  const groups: Record<string, string | undefined> = {};
  for (let index = 0; index < names.length; index++) __ntsc_json_plain_set_property_api(groups, names[index]!, match[regexp.__ntsc_name_indexes[index]!]);
  // It has no prototype (the bit of prototype.ts).
  const size = __ntsc_mem_value_address_native(groups) - 48;
  mem.writeU8(size, 0, mem.readU8(size, 0) | 2);
  const kept: unknown[] = [groups];
  if (!regexp.hasIndices) __ntsc_array_push_native(kept, true);
  const pairs = __ntsc_re_kept_list<[number, number] | undefined>(match) ?? __ntsc_re_indices(captures, offsets, 0);
  mem.writeUsize(__ntsc_mem_value_address_native(pairs), __NTSC_RE_LIST_FLAGS, __ntsc_mem_value_address_native(kept));
  mem.writeUsize(__ntsc_mem_value_address_native(match), __NTSC_RE_LIST_FLAGS, __ntsc_mem_value_address_native(pairs));
}

export function __ntsc_re_groups_indices(match: (string | undefined)[]): ([number, number] | undefined)[] | undefined {
  const pairs = __ntsc_re_kept_list<[number, number] | undefined>(match);
  return pairs === undefined || __ntsc_re_kept_list(pairs)?.length === 2 ? undefined : pairs;
}

export function __ntsc_re_groups_index(match: (string | undefined)[]): number | undefined {
  const kept = mem.readUsize(__ntsc_mem_value_address_native(match), __NTSC_RE_LIST_FLAGS);
  return kept % 8 === 1 ? (kept - 1) / 8 : __ntsc_re_kept_list<[number, number] | undefined>(match)?.[0]?.[0];
}

export function __ntsc_regexp_match_groups(match: (string | undefined)[]): unknown {
  const pairs = __ntsc_re_kept_list<[number, number] | undefined>(match);
  return pairs === undefined ? undefined : __ntsc_re_kept_list<unknown>(pairs)?.[0];
}
