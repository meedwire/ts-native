/**
 * native:map: JavaScript's Map as an ORDERED HASH TABLE (the CPython/V8 design).
 *
 * Entries live densely, in insertion order, in three parallel arrays (`__keys`,
 * `__values`, `__hashes`); `__index` is an open-addressing table (power-of-two
 * size, linear probing) of `entry position + 1` (0 empty, -1 a deleted slot)
 * from a key's hash to its entry. get/set/has/delete are O(1) amortized and the
 * iteration is the insertion order, as the specification's list of entries.
 *
 * A deleted entry stays as a hole (`__hashes[i] === -1`, key and value cleared)
 * until the table is rebuilt: only an insert that finds the entries full
 * rebuilds it, growing the index (x2) and dropping the holes. A key set again
 * after its delete goes to the end. Up to eight entries there is no index at
 * all (`__index` is empty and the lookup compares the stored hashes in a short
 * scan), so the many tiny maps of a program stay cheap.
 *
 * Iterators and `forEach` walk by position. A rebuild that drops holes moves
 * the positions, so it leaves a generation node behind (`__gen`): the old
 * position -> new position table, linked to the next generation. A walker
 * holds the node it started in and translates its position along the chain
 * (V8's transition chain); a map nobody iterates keeps only the newest node, so
 * older ones are collected. `clear` is a rebuild that drops everything.
 *
 * Keys compare by SameValueZero (NaN is one key, +0 and -0 are the same; a
 * boxed fractional number and an immediate one with the same value are the same
 * key). The hash agrees with it: numbers by value, strings by their bytes,
 * every other value by address (the collector does not move objects).
 *
 * Until 2026-12-12 the lookup was a linear scan of the key array (KNOWN_ISSUES
 * §326); before 2026-10-04 it was chained buckets of eight slots that reused a
 * freed slot (wrong order after a delete) and compared keys with === (two NaN
 * keys) (§224).
 */
import { __ntsc_array_at_native, __ntsc_array_push_native, __ntsc_array_set_native, __ntsc_layout_is_native, __ntsc_mem_value_address_native, __ntsc_string_hash_bytes_native } from "native:ts";
type __NtscMapGen = {
  /** Old position -> new position (length old size + 1); undefined on the newest node. */
  remap: number[] | undefined;
  /** The rebuild was a `clear`: every old position becomes 0. */
  cleared: boolean;
  next: __NtscMapGen | undefined;
};
export type __NtscMap = {
  __ntsc_map_kind: number;
  size: number;
  __keys: unknown[];
  __values: unknown[];
  /** Hash of each entry (0 .. 2^30 - 1), -1 for a hole. */
  __hashes: number[];
  /** Open-addressing table of entry position + 1 (0 empty, -1 deleted); empty array: no index (<= 8 entries). */
  __index: number[];
  __gen: __NtscMapGen;
};

type __NtscMapStep = { done: boolean; value: unknown };
type __NtscMapIterator = {
  __ntsc_map_iter_kind: number;
  map: __NtscMap;
  index: number;
  mode: number;
  /** The generation `index` is valid in. */
  gen: __NtscMapGen;
};

const __NTSC_MAP_KIND = 1;
const __NTSC_MAP_ITER_KIND = 2;

function __ntsc_map_make_gen(): __NtscMapGen {
  return { remap: undefined, cleared: false, next: undefined };
}

export function __ntsc_map_make_empty(): __NtscMap {
  return { __ntsc_map_kind: __NTSC_MAP_KIND, size: 0, __keys: [], __values: [], __hashes: [], __index: [], __gen: __ntsc_map_make_gen() };
}

/** A map of this runtime: an object with __NtscMap's layout (no read by name of another object). */
function __ntsc_map_is_map(value: unknown): value is __NtscMap {
  return __ntsc_layout_is_native<__NtscMap>(value);
}

function __ntsc_map_is_iter(value: unknown): value is __NtscMapIterator {
  return __ntsc_layout_is_native<__NtscMapIterator>(value);
}

/** SameValueZero. */
function __ntsc_map_same(a: unknown, b: unknown): boolean {
  return a === b || (a !== a && b !== b);
}

/** Scrambles the low bits of a hash (x * 40503 then folds the high half down); stays in 0 .. 2^30 - 1. */
function __ntsc_map_mix(h: number): number {
  const x = (h * 40503) % 1073741824;
  return x ^ (x >> 15);
}

function __ntsc_map_hash_number(n: number): number {
  if (n !== n) return 1;
  if (n - n !== 0) return n > 0 ? 2 : 3;
  const whole = Math.floor(n);
  if (whole === n) {
    // An integer (-0 too: -0 === 0): by value, folded to 0 .. 2^30 - 1.
    const r = n % 1073741824;
    return __ntsc_map_mix(r < 0 ? r + 1073741824 : r + 0);
  }
  // A fraction: the whole part and the first 30 bits of the fractional part.
  const frac = Math.floor((n - whole) * 1073741824);
  const r = (whole % 1073741824) * 31 + frac;
  const folded = r % 1073741824;
  return __ntsc_map_mix(folded < 0 ? folded + 1073741824 : folded);
}

function __ntsc_map_hash_string(text: string): number {
  return __ntsc_map_mix(__ntsc_string_hash_bytes_native(text));
}

/** The hash of a key, 0 .. 2^30 - 1, equal for keys SameValueZero considers equal. */
export function __ntsc_map_hash(key: unknown): number {
  if (typeof key === "number") return __ntsc_map_hash_number(key);
  if (typeof key === "string") return __ntsc_map_hash_string(key);
  if (key === undefined) return 4;
  if (key === null) return 5;
  if (key === true) return 6;
  if (key === false) return 7;
  // An object, array or function: by identity (the collector does not move objects).
  return __ntsc_map_mix((__ntsc_mem_value_address_native(key) % 1073741824) >> 3);
}

/** The position of the entry of `key` (whose hash is `hash`), or -1. */
export function __ntsc_map_find_index(map: __NtscMap, key: unknown, hash: number): number {
  const keys = map.__keys;
  const hashes = map.__hashes;
  const index = map.__index;
  if (index.length === 0) {
    const count = keys.length;
    let i = 0;
    while (i < count) {
      if (__ntsc_array_at_native(hashes, i) === hash && __ntsc_map_same(__ntsc_array_at_native(keys, i), key)) return i;
      i = i + 1;
    }
    return -1;
  }
  const mask = index.length - 1;
  let slot = hash & mask;
  while (true) {
    const entry = __ntsc_array_at_native(index, slot) ?? 0;
    if (entry === 0) return -1;
    if (entry > 0) {
      const position = entry - 1;
      if (__ntsc_array_at_native(hashes, position) === hash && __ntsc_map_same(__ntsc_array_at_native(keys, position), key)) return position;
    }
    slot = (slot + 1) & mask;
  }
}

/** Writes `position + 1` in the first free slot of the probe sequence of `hash`. */
function __ntsc_map_index_place(index: number[], hash: number, position: number): void {
  const mask = index.length - 1;
  let slot = hash & mask;
  let occupant = __ntsc_array_at_native(index, slot) ?? 0;
  while (occupant > 0) {
    slot = (slot + 1) & mask;
    occupant = __ntsc_array_at_native(index, slot) ?? 0;
  }
  // The sum is computed before the call: x86_64 clobbers the array register when the 3rd argument is an addition.
  const stored = position + 1;
  __ntsc_array_set_native(index, slot, stored);
}

/** Entries the table holds before an insert has to rebuild it. */
function __ntsc_map_limit(map: __NtscMap): number {
  return map.__index.length === 0 ? 8 : map.__index.length >> 1;
}

/**
 * Drops the holes (the walkers' positions are translated through a new generation) and
 * sizes the index for the live entries: none up to 4 of them, else a power of two >= 4x.
 */
function __ntsc_map_rebuild(map: __NtscMap, cleared: boolean): void {
  const count = map.__keys.length;
  const live = map.size;
  if (live < count) {
    const oldKeys = map.__keys;
    const oldValues = map.__values;
    const oldHashes = map.__hashes;
    const keys: unknown[] = [];
    const values: unknown[] = [];
    const hashes: number[] = [];
    const remap: number[] = [];
    let i = 0;
    while (i < count) {
      remap.push(hashes.length);
      const hash = __ntsc_array_at_native(oldHashes, i) ?? -1;
      if (hash >= 0 && !cleared) {
        keys.push(__ntsc_array_at_native(oldKeys, i));
        values.push(__ntsc_array_at_native(oldValues, i));
        hashes.push(hash);
      }
      i = i + 1;
    }
    remap.push(hashes.length);
    map.__keys = keys;
    map.__values = values;
    map.__hashes = hashes;
    const next = __ntsc_map_make_gen();
    const previous = map.__gen;
    previous.remap = remap;
    previous.cleared = cleared;
    previous.next = next;
    map.__gen = next;
  }
  if (live <= 4) {
    map.__index = [];
    return;
  }
  let capacity = 16;
  while (capacity < live * 4) capacity = capacity * 2;
  const index: number[] = [];
  let fill = 0;
  while (fill < capacity) {
    index.push(0);
    fill = fill + 1;
  }
  const kept = map.__hashes;
  let p = 0;
  while (p < kept.length) {
    __ntsc_map_index_place(index, __ntsc_array_at_native(kept, p) ?? 0, p);
    p = p + 1;
  }
  map.__index = index;
}

export function __ntsc_map_set(map: __NtscMap, key: unknown, value: unknown): __NtscMap {
  const hash = __ntsc_map_hash(key);
  const found = __ntsc_map_find_index(map, key, hash);
  if (found >= 0) {
    __ntsc_array_set_native(map.__values, found, value);
    return map;
  }
  if (map.__keys.length >= __ntsc_map_limit(map)) __ntsc_map_rebuild(map, false);
  const position = map.__keys.length;
  // -0 is stored as +0 (Map.prototype.set): -0 + 0 is +0, every other number stays.
  map.__keys.push(typeof key === "number" ? key + 0 : key);
  map.__values.push(value);
  map.__hashes.push(hash);
  if (map.__index.length > 0) __ntsc_map_index_place(map.__index, hash, position);
  map.size = map.size + 1;
  return map;
}

function __ntsc_map_get(map: __NtscMap, key: unknown): unknown {
  const index = __ntsc_map_find_index(map, key, __ntsc_map_hash(key));
  return index < 0 ? undefined : __ntsc_array_at_native(map.__values, index);
}

function __ntsc_map_has(map: __NtscMap, key: unknown): boolean {
  return __ntsc_map_find_index(map, key, __ntsc_map_hash(key)) >= 0;
}

function __ntsc_map_delete(map: __NtscMap, key: unknown): boolean {
  const hash = __ntsc_map_hash(key);
  const position = __ntsc_map_find_index(map, key, hash);
  if (position < 0) return false;
  const index = map.__index;
  if (index.length > 0) {
    // The slot that points at the entry becomes a deleted slot (probe sequences go through it).
    const mask = index.length - 1;
    let slot = hash & mask;
    let occupant = __ntsc_array_at_native(index, slot) ?? 0;
    while (occupant !== position + 1) {
      slot = (slot + 1) & mask;
      occupant = __ntsc_array_at_native(index, slot) ?? 0;
    }
    __ntsc_array_set_native(index, slot, -1);
  }
  __ntsc_array_set_native(map.__hashes, position, -1);
  __ntsc_array_set_native(map.__keys, position, undefined);
  __ntsc_array_set_native(map.__values, position, undefined);
  map.size = map.size - 1;
  return true;
}

function __ntsc_map_clear(map: __NtscMap) {
  if (map.__keys.length === 0) return;
  map.size = 0;
  __ntsc_map_rebuild(map, true);
}

function __ntsc_map_size(map: __NtscMap): number {
  return map.size;
}

/** `position`, valid in generation `gen`, translated to the map's current generation. */
function __ntsc_map_resync(gen: __NtscMapGen, position: number): number {
  let node = gen;
  let at = position;
  while (node.next !== undefined) {
    const remap = node.remap;
    if (node.cleared || remap === undefined) {
      at = 0;
    } else {
      const last = remap.length - 1;
      at = __ntsc_array_at_native(remap, at < last ? at : last) ?? 0;
    }
    node = node.next;
  }
  return at;
}

function __ntsc_map_iter_new(map: __NtscMap, mode: number): __NtscMapIterator {
  return { __ntsc_map_iter_kind: __NTSC_MAP_ITER_KIND, map, index: 0, mode, gen: map.__gen };
}

/** The position of the first live entry at or after `start` (valid in the iterator's generation), in the current generation, or -1. */
function __ntsc_map_iter_find_next(iter: __NtscMapIterator, start: number): number {
  const map = iter.map;
  const hashes = map.__hashes;
  const count = hashes.length;
  let i = iter.gen === map.__gen ? start : __ntsc_map_resync(iter.gen, start);
  while (i < count) {
    if ((__ntsc_array_at_native(hashes, i) ?? -1) >= 0) return i;
    i = i + 1;
  }
  return -1;
}

function __ntsc_map_iter_done(iter: __NtscMapIterator, index: number): boolean {
  return __ntsc_map_iter_find_next(iter, index) < 0;
}

/** Mode 1: the key; mode 2: the value; mode 0: `[key, value]`. */
function __ntsc_map_iter_value(iter: __NtscMapIterator, index: number): unknown {
  const idx = __ntsc_map_iter_find_next(iter, index);
  if (idx < 0) return undefined;
  const key = __ntsc_array_at_native(iter.map.__keys, idx);
  const value = __ntsc_array_at_native(iter.map.__values, idx);
  if (iter.mode === 1) return key;
  if (iter.mode === 2) return value;
  return [key, value];
}

/** The position after the next live entry, in the map's current generation (the iterator now lives there). */
function __ntsc_map_iter_next_index(iter: __NtscMapIterator, index: number): number {
  const idx = __ntsc_map_iter_find_next(iter, index);
  if (idx < 0) {
    const moved = iter.gen === iter.map.__gen ? index : __ntsc_map_resync(iter.gen, index);
    iter.gen = iter.map.__gen;
    return moved;
  }
  iter.gen = iter.map.__gen;
  return idx + 1;
}

/** `for...of` over an iterator the program holds: the place is kept in it, so what is left after a `break` is still there. */
function __ntsc_map_iter_more(iter: __NtscMapIterator): boolean {
  return !__ntsc_map_iter_done(iter, iter.index);
}

function __ntsc_map_iter_take(iter: __NtscMapIterator): unknown {
  const value = __ntsc_map_iter_value(iter, iter.index);
  iter.index = __ntsc_map_iter_next_index(iter, iter.index);
  return value;
}

function __ntsc_map_iter_next(iter: __NtscMapIterator): __NtscMapStep {
  const done = __ntsc_map_iter_done(iter, iter.index);
  if (done) return { done: true, value: undefined };
  const value = __ntsc_map_iter_value(iter, iter.index);
  iter.index = __ntsc_map_iter_next_index(iter, iter.index);
  return { done: false, value };
}

function __ntsc_map_entries(map: __NtscMap): __NtscMapIterator {
  return __ntsc_map_iter_new(map, 0);
}

function __ntsc_map_keys(map: __NtscMap): __NtscMapIterator {
  return __ntsc_map_iter_new(map, 1);
}

function __ntsc_map_values(map: __NtscMap): __NtscMapIterator {
  return __ntsc_map_iter_new(map, 2);
}

/** Visits entries set during the walk and skips the ones deleted before their turn, as Map.prototype.forEach. */
function __ntsc_map_forEach(
  map: __NtscMap,
  cb: (value: unknown, key: unknown, map: __NtscMap) => void,
) {
  let i = 0;
  while (i < map.__keys.length) {
    if ((__ntsc_array_at_native(map.__hashes, i) ?? -1) >= 0) {
      const gen = map.__gen;
      cb(__ntsc_array_at_native(map.__values, i), __ntsc_array_at_native(map.__keys, i), map);
      // A rebuild during the callback moved the positions: translate the next one.
      i = gen === map.__gen ? i + 1 : __ntsc_map_resync(gen, i + 1);
    } else {
      i = i + 1;
    }
  }
}

function __ntsc_map_init_from_iterable(map: __NtscMap, iterable: unknown) {
  if (__ntsc_map_is_map(iterable)) {
    let i = 0;
    while (i < iterable.__keys.length) {
      if ((__ntsc_array_at_native(iterable.__hashes, i) ?? -1) >= 0) {
        __ntsc_map_set(map, __ntsc_array_at_native(iterable.__keys, i), __ntsc_array_at_native(iterable.__values, i));
      }
      i = i + 1;
    }
    return;
  }
  // `new Map([[k, v], ...])`: an array of [key, value] pairs.
  if (Array.isArray(iterable)) {
    const list = iterable as unknown[];
    let i = 0;
    while (i < list.length) {
      const pair = __ntsc_array_at_native(list, i);
      if (Array.isArray(pair)) {
        const entry = pair as unknown[];
        __ntsc_map_set(map, __ntsc_array_at_native(entry, 0), __ntsc_array_at_native(entry, 1));
      }
      i = i + 1;
    }
    return;
  }
  if (!__ntsc_map_is_iter(iterable)) return;
  // What is left of it: a `next()` before this took the first ones.
  let index = iterable.index;
  while (!__ntsc_map_iter_done(iterable, index)) {
    const entry = __ntsc_map_iter_value(iterable, index) as unknown[];
    __ntsc_map_set(map, __ntsc_array_at_native(entry, 0), __ntsc_array_at_native(entry, 1));
    index = __ntsc_map_iter_next_index(iterable, index);
  }
  iterable.index = index;
}

/** What a spread, an array pattern and `Array.from` walk: the values of a Map or of the rest of its iterator, in order. Anything else is given back. */
function __ntsc_map_to_array(source: unknown): unknown {
  const walk = __ntsc_map_is_map(source) ? __ntsc_map_iter_new(source, 0) : source;
  if (!__ntsc_map_is_iter(walk)) return source;
  const out: unknown[] = [];
  while (!__ntsc_map_iter_done(walk, walk.index)) {
    __ntsc_array_push_native(out, __ntsc_map_iter_value(walk, walk.index));
    walk.index = __ntsc_map_iter_next_index(walk, walk.index);
  }
  return out;
}

function __ntsc_map_new(iterable?: unknown): __NtscMap {
  const map = __ntsc_map_make_empty();
  if (iterable !== undefined && iterable !== null) {
    __ntsc_map_init_from_iterable(map, iterable);
  }
  return map;
}
