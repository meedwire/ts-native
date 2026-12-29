/**
 * `Object.groupBy(items, keyOf)`. The lowering gives the items as a list. The groups are found by the hash of the key, in a table that lives as long as the
 * call; the object has each key written once. The result has no prototype (the bit of prototype.ts).
 */
import { __ntsc_array_push_native, __ntsc_json_plain_set_property_api, __ntsc_mem_value_address_native, __ntsc_string_hash_bytes_native } from "native:ts";
import { mem } from "native:mem";

// Keys that end in a count have hashes in a row: an odd factor takes them apart, and after the mask the product stays small.
const __NTSC_GROUP_SPREAD = 409;

/** The place of each group, one more than it, by the hash of its key: twice as many places as groups, or more. */
function __ntsc_group_table(hashes: number[], places: number): number[] {
  const table: number[] = [];
  for (let slot = 0; slot < places; slot++) __ntsc_array_push_native(table, 0);
  for (let group = 0; group < hashes.length; group++) {
    let slot = ((hashes[group]! & (places - 1)) * __NTSC_GROUP_SPREAD) & (places - 1);
    while (table[slot]! !== 0) slot = (slot + 1) & (places - 1);
    table[slot] = group + 1;
  }
  return table;
}

export function __ntsc_object_group_by(items: unknown[], keyOf: (item: unknown, index: number) => unknown): unknown {
  const out: Record<string, unknown> = {}, keys: string[] = [], hashes: number[] = [], groups: unknown[][] = [];
  let table = __ntsc_group_table(hashes, 16), mask = 15;
  for (let index = 0; index < items.length; index++) {
    const item = items[index], given = keyOf(item, index), key = typeof given === "string" ? given : "" + given;
    const hash = __ntsc_string_hash_bytes_native(key);
    let slot = ((hash & mask) * __NTSC_GROUP_SPREAD) & mask, group = table[slot]!;
    while (group !== 0 && (hashes[group - 1]! !== hash || keys[group - 1]! !== key)) {
      slot = (slot + 1) & mask;
      group = table[slot]!;
    }
    if (group === 0) {
      const made: unknown[] = [];
      __ntsc_json_plain_set_property_api(out, key, made);
      __ntsc_array_push_native(keys, key);
      __ntsc_array_push_native(hashes, hash);
      __ntsc_array_push_native(groups, made);
      group = keys.length;
      table[slot] = group;
      if (group * 2 > mask) {
        mask = mask * 2 + 1;
        table = __ntsc_group_table(hashes, mask + 1);
      }
    }
    __ntsc_array_push_native(groups[group - 1]!, item);
  }
  const size = __ntsc_mem_value_address_native(out) - 48;
  mem.writeU8(size, 0, mem.readU8(size, 0) | 2);
  return out;
}
