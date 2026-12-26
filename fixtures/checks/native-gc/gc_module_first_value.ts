// What a module variable held first is garbage after the variable changes, like what it held later.
import { abi, foreign } from "native:ffi";
import type { i32, usize } from "native:ffi";

const collector = foreign.lib("c");
const collect = collector.fn<() => usize>("ntsc_gc_collect");
const liveBytes = collector.fn<() => usize>("ntsc_gc_live_bytes");

class Item { n: number; constructor(n: number) { this.n = n; } }
let list: Item[] = [];
let first: Item[] | null = fill([]);
function fill(items: Item[]): Item[] { for (let i = 0; i < 50000; i += 1) items.push(new Item(i)); return items; }
fill(list);

// The collector reads the stack as it is, with what an older call left there: these calls write over it.
function overwrite(depth: number): number { return depth === 0 ? 0 : 1 + overwrite(depth - 1); }
overwrite(64);
function settled(): number {
  overwrite(64);
  collect();
  return liveBytes();
}

@abi("value", "raw-return")
function gc_module_first_value_result(): i32 {
  const full = settled();
  if (list.length + (first === null ? 0 : first.length) !== 100000) return 1;
  list = [];
  const half = settled();
  if (full - half < 50000 * 8) return 2;
  first = null;
  if (half - settled() < 50000 * 8) return 3;
  return 0;
}
