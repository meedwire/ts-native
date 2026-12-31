/** `Map.groupBy(items, keyOf)`, woven only when a source calls it: the lowering gives the items as a list. */
import { __ntsc_array_push_native } from "native:ts";
import { __ntsc_map_find_index, __ntsc_map_hash, __ntsc_map_make_empty, __ntsc_map_set, type __NtscMap } from "./index.ts";

export function __ntsc_map_group_by(items: unknown[], keyOf: (item: unknown, index: number) => unknown): __NtscMap {
  const out = __ntsc_map_make_empty(), groups: unknown[][] = [];
  for (let index = 0; index < items.length; index++) {
    // Nothing leaves this map, so its entries are in the places of their groups.
    const item = items[index], key = keyOf(item, index), found = __ntsc_map_find_index(out, key, __ntsc_map_hash(key));
    if (found >= 0) {
      __ntsc_array_push_native(groups[found]!, item);
      continue;
    }
    const made: unknown[] = [item];
    __ntsc_array_push_native(groups, made);
    __ntsc_map_set(out, key, made);
  }
  return out;
}
