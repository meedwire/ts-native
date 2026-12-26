/**
 * native:set: JavaScript's Set as an ORDERED HASH TABLE, the same design as
 * native:map (features/map/runtime/index.ts has the full account): the values
 * live densely, in insertion order, in `__values` with their hashes in
 * `__hashes`; `__index` is an open-addressing table of `position + 1` from a
 * hash to its entry (empty up to eight entries). add/has/delete are O(1)
 * amortized. A deleted value leaves a hole (`__hashes[i] === -1`) until an add
 * that finds the table full rebuilds it; iterators and `forEach` walk by
 * position and translate it through the generation chain (`__gen`) when a
 * rebuild moved the positions. Values compare by SameValueZero (NaN is one
 * value, +0 and -0 the same); the hash agrees with it.
 *
 * Until 2026-12-12 the lookup was a linear scan (KNOWN_ISSUES §326); before
 * 2026-10-04 the set was eight fixed slots and an add to a full set was dropped
 * in silence (§224).
 */
import { __ntsc_array_at_native, __ntsc_array_push_native, __ntsc_array_set_native, __ntsc_layout_is_native, __ntsc_mem_value_address_native, __ntsc_string_hash_bytes_native } from "native:ts";
import "native:string";
type __NtscSetGen = {
  /** Old position -> new position (length old size + 1); undefined on the newest node. */
  remap: number[] | undefined;
  /** The rebuild was a `clear`: every old position becomes 0. */
  cleared: boolean;
  next: __NtscSetGen | undefined;
};
type __NtscSet = {
  __ntsc_set_kind: number;
  size: number;
  __values: unknown[];
  /** Hash of each value (0 .. 2^30 - 1), -1 for a hole. */
  __hashes: number[];
  /** Open-addressing table of position + 1 (0 empty, -1 deleted); empty array: no index (<= 8 values). */
  __index: number[];
  __gen: __NtscSetGen;
};

type __NtscSetStep = { done: boolean; value: unknown };
type __NtscSetIterator = {
  __ntsc_set_iter_kind: number;
  set: __NtscSet;
  index: number;
  mode: number;
  /** The generation `index` is valid in. */
  gen: __NtscSetGen;
};

const __NTSC_SET_KIND = 1;
const __NTSC_SET_ITER_KIND = 2;

function __ntsc_set_make_gen(): __NtscSetGen {
  return { remap: undefined, cleared: false, next: undefined };
}

function __ntsc_set_make_empty(): __NtscSet {
  return { __ntsc_set_kind: __NTSC_SET_KIND, size: 0, __values: [], __hashes: [], __index: [], __gen: __ntsc_set_make_gen() };
}

/** A set of this runtime: an object with __NtscSet's layout (no read by name of another object). */
function __ntsc_set_is_set(value: unknown): value is __NtscSet {
  return __ntsc_layout_is_native<__NtscSet>(value);
}

function __ntsc_set_is_iter(value: unknown): value is __NtscSetIterator {
  return __ntsc_layout_is_native<__NtscSetIterator>(value);
}

/** SameValueZero. */
function __ntsc_set_same(a: unknown, b: unknown): boolean {
  return a === b || (a !== a && b !== b);
}

/** Scrambles the low bits of a hash (x * 40503 then folds the high half down); stays in 0 .. 2^30 - 1. */
function __ntsc_set_mix(h: number): number {
  const x = (h * 40503) % 1073741824;
  return x ^ (x >> 15);
}

function __ntsc_set_hash_number(n: number): number {
  if (n !== n) return 1;
  if (n - n !== 0) return n > 0 ? 2 : 3;
  const whole = Math.floor(n);
  if (whole === n) {
    // An integer (-0 too: -0 === 0): by value, folded to 0 .. 2^30 - 1.
    const r = n % 1073741824;
    return __ntsc_set_mix(r < 0 ? r + 1073741824 : r + 0);
  }
  // A fraction: the whole part and the first 30 bits of the fractional part.
  const frac = Math.floor((n - whole) * 1073741824);
  const r = (whole % 1073741824) * 31 + frac;
  const folded = r % 1073741824;
  return __ntsc_set_mix(folded < 0 ? folded + 1073741824 : folded);
}

function __ntsc_set_hash_string(text: string): number {
  return __ntsc_set_mix(__ntsc_string_hash_bytes_native(text));
}

/** The hash of a value, 0 .. 2^30 - 1, equal for values SameValueZero considers equal. */
function __ntsc_set_hash(value: unknown): number {
  if (typeof value === "number") return __ntsc_set_hash_number(value);
  if (typeof value === "string") return __ntsc_set_hash_string(value);
  if (value === undefined) return 4;
  if (value === null) return 5;
  if (value === true) return 6;
  if (value === false) return 7;
  // An object, array or function: by identity (the collector does not move objects).
  return __ntsc_set_mix((__ntsc_mem_value_address_native(value) % 1073741824) >> 3);
}

/** The position of the entry of `value` (whose hash is `hash`), or -1. */
function __ntsc_set_find_index(set: __NtscSet, value: unknown, hash: number): number {
  const values = set.__values;
  const hashes = set.__hashes;
  const index = set.__index;
  if (index.length === 0) {
    const count = values.length;
    let i = 0;
    while (i < count) {
      if (__ntsc_array_at_native(hashes, i) === hash && __ntsc_set_same(__ntsc_array_at_native(values, i), value)) return i;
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
      if (__ntsc_array_at_native(hashes, position) === hash && __ntsc_set_same(__ntsc_array_at_native(values, position), value)) return position;
    }
    slot = (slot + 1) & mask;
  }
}

/** Writes `position + 1` in the first free slot of the probe sequence of `hash`. */
function __ntsc_set_index_place(index: number[], hash: number, position: number): void {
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

/** Entries the table holds before an add has to rebuild it. */
function __ntsc_set_limit(set: __NtscSet): number {
  return set.__index.length === 0 ? 8 : set.__index.length >> 1;
}

/**
 * Drops the holes (the walkers' positions are translated through a new generation) and
 * sizes the index for the live values: none up to 4 of them, else a power of two >= 4x.
 */
function __ntsc_set_rebuild(set: __NtscSet, cleared: boolean): void {
  const count = set.__values.length;
  const live = set.size;
  if (live < count) {
    const oldValues = set.__values;
    const oldHashes = set.__hashes;
    const values: unknown[] = [];
    const hashes: number[] = [];
    const remap: number[] = [];
    let i = 0;
    while (i < count) {
      remap.push(hashes.length);
      const hash = __ntsc_array_at_native(oldHashes, i) ?? -1;
      if (hash >= 0 && !cleared) {
        values.push(__ntsc_array_at_native(oldValues, i));
        hashes.push(hash);
      }
      i = i + 1;
    }
    remap.push(hashes.length);
    set.__values = values;
    set.__hashes = hashes;
    const next = __ntsc_set_make_gen();
    const previous = set.__gen;
    previous.remap = remap;
    previous.cleared = cleared;
    previous.next = next;
    set.__gen = next;
  }
  if (live <= 4) {
    set.__index = [];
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
  const kept = set.__hashes;
  let p = 0;
  while (p < kept.length) {
    __ntsc_set_index_place(index, __ntsc_array_at_native(kept, p) ?? 0, p);
    p = p + 1;
  }
  set.__index = index;
}

function __ntsc_set_add(set: __NtscSet, value: unknown): __NtscSet {
  const hash = __ntsc_set_hash(value);
  if (__ntsc_set_find_index(set, value, hash) >= 0) return set;
  if (set.__values.length >= __ntsc_set_limit(set)) __ntsc_set_rebuild(set, false);
  const position = set.__values.length;
  // -0 is stored as +0 (Set.prototype.add): -0 + 0 is +0, every other number stays.
  set.__values.push(typeof value === "number" ? value + 0 : value);
  set.__hashes.push(hash);
  if (set.__index.length > 0) __ntsc_set_index_place(set.__index, hash, position);
  set.size = set.size + 1;
  return set;
}

function __ntsc_set_has(set: __NtscSet, value: unknown): boolean {
  return __ntsc_set_find_index(set, value, __ntsc_set_hash(value)) >= 0;
}

function __ntsc_set_delete(set: __NtscSet, value: unknown): boolean {
  const hash = __ntsc_set_hash(value);
  const position = __ntsc_set_find_index(set, value, hash);
  if (position < 0) return false;
  const index = set.__index;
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
  __ntsc_array_set_native(set.__hashes, position, -1);
  __ntsc_array_set_native(set.__values, position, undefined);
  set.size = set.size - 1;
  return true;
}

function __ntsc_set_clear(set: __NtscSet) {
  if (set.__values.length === 0) return;
  set.size = 0;
  __ntsc_set_rebuild(set, true);
}

function __ntsc_set_size(set: __NtscSet): number {
  return set.size;
}

/** `position`, valid in generation `gen`, translated to the set's current generation. */
function __ntsc_set_resync(gen: __NtscSetGen, position: number): number {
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

function __ntsc_set_iter_new(set: __NtscSet, mode: number): __NtscSetIterator {
  return { __ntsc_set_iter_kind: __NTSC_SET_ITER_KIND, set, index: 0, mode, gen: set.__gen };
}

/** The position of the first live value at or after `start` (valid in the iterator's generation), in the current generation, or -1. */
function __ntsc_set_iter_find_next(iter: __NtscSetIterator, start: number): number {
  const set = iter.set;
  const hashes = set.__hashes;
  const count = hashes.length;
  let i = iter.gen === set.__gen ? start : __ntsc_set_resync(iter.gen, start);
  while (i < count) {
    if ((__ntsc_array_at_native(hashes, i) ?? -1) >= 0) return i;
    i = i + 1;
  }
  return -1;
}

function __ntsc_set_iter_done(iter: __NtscSetIterator, index: number): boolean {
  return __ntsc_set_iter_find_next(iter, index) < 0;
}

function __ntsc_set_iter_value(iter: __NtscSetIterator, index: number): unknown {
  const idx = __ntsc_set_iter_find_next(iter, index);
  if (idx < 0) return undefined;
  const value = __ntsc_array_at_native(iter.set.__values, idx);
  if (iter.mode === 2) return [value, value];
  return value;
}

/** The position after the next live value, in the set's current generation (the iterator now lives there). */
function __ntsc_set_iter_next_index(iter: __NtscSetIterator, index: number): number {
  const idx = __ntsc_set_iter_find_next(iter, index);
  if (idx < 0) {
    const moved = iter.gen === iter.set.__gen ? index : __ntsc_set_resync(iter.gen, index);
    iter.gen = iter.set.__gen;
    return moved;
  }
  iter.gen = iter.set.__gen;
  return idx + 1;
}

/** `for...of` over an iterator the program holds: the place is kept in it, so what is left after a `break` is still there. */
function __ntsc_set_iter_more(iter: __NtscSetIterator): boolean {
  return !__ntsc_set_iter_done(iter, iter.index);
}

function __ntsc_set_iter_take(iter: __NtscSetIterator): unknown {
  const value = __ntsc_set_iter_value(iter, iter.index);
  iter.index = __ntsc_set_iter_next_index(iter, iter.index);
  return value;
}

function __ntsc_set_iter_next(iter: __NtscSetIterator): __NtscSetStep {
  const done = __ntsc_set_iter_done(iter, iter.index);
  if (done) return { done: true, value: undefined };
  const value = __ntsc_set_iter_value(iter, iter.index);
  iter.index = __ntsc_set_iter_next_index(iter, iter.index);
  return { done: false, value };
}

function __ntsc_set_keys(set: __NtscSet): __NtscSetIterator {
  return __ntsc_set_iter_new(set, 1);
}

function __ntsc_set_values(set: __NtscSet): __NtscSetIterator {
  return __ntsc_set_iter_new(set, 0);
}

function __ntsc_set_entries(set: __NtscSet): __NtscSetIterator {
  return __ntsc_set_iter_new(set, 2);
}

/** Visits values added during the walk and skips the ones deleted before their turn, as Set.prototype.forEach. */
function __ntsc_set_forEach(
  set: __NtscSet,
  cb: (value: unknown, key: unknown, set: __NtscSet) => void,
) {
  let i = 0;
  while (i < set.__values.length) {
    if ((__ntsc_array_at_native(set.__hashes, i) ?? -1) >= 0) {
      const gen = set.__gen;
      const value = __ntsc_array_at_native(set.__values, i);
      cb(value, value, set);
      // A rebuild during the callback moved the positions: translate the next one.
      i = gen === set.__gen ? i + 1 : __ntsc_set_resync(gen, i + 1);
    } else {
      i = i + 1;
    }
  }
}

function __ntsc_set_init_from_iterable(set: __NtscSet, iterable: unknown) {
  if (__ntsc_set_is_set(iterable)) {
    let i = 0;
    while (i < iterable.__values.length) {
      if ((__ntsc_array_at_native(iterable.__hashes, i) ?? -1) >= 0) __ntsc_set_add(set, __ntsc_array_at_native(iterable.__values, i));
      i = i + 1;
    }
    return;
  }
  if (Array.isArray(iterable)) {
    const list = iterable as unknown[];
    let i = 0;
    while (i < list.length) {
      __ntsc_set_add(set, __ntsc_array_at_native(list, i));
      i = i + 1;
    }
    return;
  }
  if (typeof iterable === "string") {
    for (const letter of iterable) __ntsc_set_add(set, letter);
    return;
  }
  if (!__ntsc_set_is_iter(iterable)) return;
  // What is left of it: a `next()` before this took the first ones.
  let index = iterable.index;
  while (!__ntsc_set_iter_done(iterable, index)) {
    __ntsc_set_add(set, __ntsc_set_iter_value(iterable, index));
    index = __ntsc_set_iter_next_index(iterable, index);
  }
  iterable.index = index;
}

/** What a spread, an array pattern and `Array.from` walk: the values of a Set or of the rest of its iterator, in order. Anything else is given back. */
function __ntsc_set_to_array(source: unknown): unknown {
  const walk = __ntsc_set_is_set(source) ? __ntsc_set_iter_new(source, 0) : source;
  if (!__ntsc_set_is_iter(walk)) return source;
  const out: unknown[] = [];
  while (!__ntsc_set_iter_done(walk, walk.index)) {
    __ntsc_array_push_native(out, __ntsc_set_iter_value(walk, walk.index));
    walk.index = __ntsc_set_iter_next_index(walk, walk.index);
  }
  return out;
}

function __ntsc_set_new(iterable?: unknown): __NtscSet {
  const set = __ntsc_set_make_empty();
  if (iterable !== undefined && iterable !== null) {
    __ntsc_set_init_from_iterable(set, iterable);
  }
  return set;
}

// --- ES2025 set methods (Node 22): the argument is another native Set. ---

function __ntsc_set_union(set: __NtscSet, other: __NtscSet): __NtscSet {
  const out = __ntsc_set_new(set);
  __ntsc_set_init_from_iterable(out, other);
  return out;
}

function __ntsc_set_intersection(set: __NtscSet, other: __NtscSet): __NtscSet {
  const out = __ntsc_set_make_empty();
  let i = 0;
  while (i < set.__values.length) {
    if ((__ntsc_array_at_native(set.__hashes, i) ?? -1) >= 0 && __ntsc_set_has(other, __ntsc_array_at_native(set.__values, i))) __ntsc_set_add(out, __ntsc_array_at_native(set.__values, i));
    i = i + 1;
  }
  return out;
}

function __ntsc_set_difference(set: __NtscSet, other: __NtscSet): __NtscSet {
  const out = __ntsc_set_make_empty();
  let i = 0;
  while (i < set.__values.length) {
    if ((__ntsc_array_at_native(set.__hashes, i) ?? -1) >= 0 && !__ntsc_set_has(other, __ntsc_array_at_native(set.__values, i))) __ntsc_set_add(out, __ntsc_array_at_native(set.__values, i));
    i = i + 1;
  }
  return out;
}

function __ntsc_set_symmetricDifference(set: __NtscSet, other: __NtscSet): __NtscSet {
  const out = __ntsc_set_difference(set, other);
  let i = 0;
  while (i < other.__values.length) {
    if ((__ntsc_array_at_native(other.__hashes, i) ?? -1) >= 0 && !__ntsc_set_has(set, __ntsc_array_at_native(other.__values, i))) __ntsc_set_add(out, __ntsc_array_at_native(other.__values, i));
    i = i + 1;
  }
  return out;
}

function __ntsc_set_isSubsetOf(set: __NtscSet, other: __NtscSet): boolean {
  let i = 0;
  while (i < set.__values.length) {
    if ((__ntsc_array_at_native(set.__hashes, i) ?? -1) >= 0 && !__ntsc_set_has(other, __ntsc_array_at_native(set.__values, i))) return false;
    i = i + 1;
  }
  return true;
}

function __ntsc_set_isSupersetOf(set: __NtscSet, other: __NtscSet): boolean {
  return __ntsc_set_isSubsetOf(other, set);
}

function __ntsc_set_isDisjointFrom(set: __NtscSet, other: __NtscSet): boolean {
  return __ntsc_set_intersection(set, other).size === 0;
}
