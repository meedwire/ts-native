/**
 * native:array runtime — the Array.prototype methods and array spread, woven
 * only into programs that use them. `features/array/resolve-pass.ts` rewrites
 * `xs.method(args)` on a value typed as an array into `__ntsc_array_<method>(xs, args)`.
 *
 * Semantics follow ECMAScript for dense arrays: callbacks receive
 * (value, index, array) and the optional `thisArg`; a callback visits the
 * indices below the length the method started with; relative indices count
 * from the end when negative.
 *
 * Spread (`[a, ...xs]`, `f(...xs)`) reads the source by index up to its length:
 * arrays and array-likes only. A string is first split into its code points by the
 * lowering (`__ntsc_string_code_points`); Set and Map need the iterator protocol, not supported yet.
 */
import {
  __ntsc_array_is_array,
  __ntsc_array_pop_native,
  __ntsc_array_push_native,
  __ntsc_json_plain_get_property_api,
  __ntsc_string_byte_at_native,
  __ntsc_string_byte_length_native,
  __ntsc_string_from_code_unit_native,
  __ntsc_string_slice_native,
} from "native:ts";

type Visitor = (value: unknown, index: number, array: unknown[]) => unknown;
type Reducer = (accumulator: unknown, value: unknown, index: number, array: unknown[]) => unknown;

/** ToIntegerOrInfinity + clamp of a relative index (`slice`, `fill`, `at`, `indexOf`). */
function relativeIndex(value: unknown, length: number, fallback: number): number {
  if (typeof value !== "number") return fallback;
  if (value !== value) return 0;
  const integer = value < 0 ? -Math.floor(-value) : Math.floor(value);
  if (integer < 0) return length + integer < 0 ? 0 : length + integer;
  return integer > length ? length : integer;
}

/**
 * The code points of `text` (UTF-8 lead byte gives 1 to 4 bytes), each as a string: the value form behind
 * `[...s]`, `f(...s)`, `const [a, b] = s`, `new Set(s)` and `Array.from(s)`. `for (ch of s)` walks the string
 * inline with the same rule: `codePointWidth` in parser/lower.ts is its twin, change both together. Independent
 * of how `length` counts (KNOWN_ISSUES §260). A truncated tail (never valid UTF-8) is clamped to the data.
 */
export function __ntsc_string_code_points(text: string): string[] {
  const out: string[] = [];
  const size = __ntsc_string_byte_length_native(text);
  let cursor = 0;
  while (cursor < size) {
    const lead = __ntsc_string_byte_at_native(text, cursor);
    const width = lead < 128 ? 1 : lead < 224 ? 2 : lead < 240 ? 3 : 4;
    const end = cursor + width < size ? cursor + width : size;
    __ntsc_array_push_native(out, lead < 128 ? __ntsc_string_from_code_unit_native(lead) : __ntsc_string_slice_native(text, cursor, end));
    cursor = end;
  }
  return out;
}

/** What a loop, a spread or a pattern walks of a value that may be a string: its code points, or the value itself. */
export function __ntsc_text_points(source: unknown): unknown {
  return typeof source === "string" ? __ntsc_string_code_points(source) : source;
}

export function __ntsc_array_append(target: unknown[], source: unknown[]): unknown[] {
  const count = source.length;
  for (let index = 0; index < count; index++) {
    __ntsc_array_push_native(target, source[index]);
  }
  return target;
}

/**
 * `Math.max(...xs)` / `Math.min(...xs)`: the fold of a list known only at run time. The two-argument
 * `Math.max/min` owns the ECMAScript corner cases (NaN wins, -0 < +0); an empty list is the identity.
 */
export function __ntsc_math_max_list(values: number[]): number {
  let best = -Infinity;
  const count = values.length;
  for (let index = 0; index < count; index++) best = Math.max(best, values[index]!);
  return best;
}

export function __ntsc_math_min_list(values: number[]): number {
  let best = Infinity;
  const count = values.length;
  for (let index = 0; index < count; index++) best = Math.min(best, values[index]!);
  return best;
}

/** `xs.push(...items)`: the new length. */
export function __ntsc_array_push_all(target: unknown[], items: unknown[]): number {
  __ntsc_array_append(target, items);
  return target.length;
}

/** Up to this many items a join appends one by one; past it, it joins two halves. */
const __ntsc_array_join_run = 16;

export function __ntsc_array_join(array: unknown[], separator?: string): string {
  return __ntsc_array_join_range(array, separator === undefined ? "," : separator, 0, array.length);
}

/**
 * The items from `from` up to `to`, in order. An append copies the whole text made so far, so appending every item costs
 * the square of the list; in halves each byte is copied once per level.
 */
function __ntsc_array_join_range(array: unknown[], glue: string, from: number, to: number): string {
  if (to - from > __ntsc_array_join_run) {
    const middle = (from + to) >> 1;
    const head = __ntsc_array_join_range(array, glue, from, middle) + glue;
    return head + __ntsc_array_join_range(array, glue, middle, to);
  }
  let out = "";
  for (let index = from; index < to; index++) {
    if (index > from) out += glue;
    const value = array[index];
    if (value === undefined || value === null) continue;
    // A nested array prints through its own join, as Array.prototype.toString does.
    if (__ntsc_array_is_array(value)) out += __ntsc_array_join(value);
    else out += "" + value;
  }
  return out;
}

export function __ntsc_array_for_each(array: unknown[], visitor: Visitor, thisArg?: unknown): void {
  const length = array.length;
  for (let index = 0; index < length && index < array.length; index++) {
    visitor.call(thisArg, array[index], index, array);
  }
}

export function __ntsc_array_map(array: unknown[], visitor: Visitor, thisArg?: unknown): unknown[] {
  const out: unknown[] = [];
  const length = array.length;
  for (let index = 0; index < length; index++) {
    __ntsc_array_push_native(out, index < array.length ? visitor.call(thisArg, array[index], index, array) : undefined);
  }
  return out;
}

export function __ntsc_array_filter(array: unknown[], visitor: Visitor, thisArg?: unknown): unknown[] {
  const out: unknown[] = [];
  const length = array.length;
  for (let index = 0; index < length && index < array.length; index++) {
    const value = array[index];
    if (visitor.call(thisArg, value, index, array)) __ntsc_array_push_native(out, value);
  }
  return out;
}

export function __ntsc_array_some(array: unknown[], visitor: Visitor, thisArg?: unknown): boolean {
  const length = array.length;
  for (let index = 0; index < length && index < array.length; index++) {
    if (visitor.call(thisArg, array[index], index, array)) return true;
  }
  return false;
}

export function __ntsc_array_every(array: unknown[], visitor: Visitor, thisArg?: unknown): boolean {
  const length = array.length;
  for (let index = 0; index < length && index < array.length; index++) {
    if (!visitor.call(thisArg, array[index], index, array)) return false;
  }
  return true;
}

export function __ntsc_array_find(array: unknown[], visitor: Visitor, thisArg?: unknown): unknown {
  const length = array.length;
  for (let index = 0; index < length; index++) {
    const value = index < array.length ? array[index] : undefined;
    if (visitor.call(thisArg, value, index, array)) return value;
  }
  return undefined;
}

export function __ntsc_array_find_index(array: unknown[], visitor: Visitor, thisArg?: unknown): number {
  const length = array.length;
  for (let index = 0; index < length; index++) {
    const value = index < array.length ? array[index] : undefined;
    if (visitor.call(thisArg, value, index, array)) return index;
  }
  return -1;
}

/** `reduce(fn)` starts from the first element; `reduce(fn, init)` from `init`. */
export function __ntsc_array_reduce(array: unknown[], reducer: Reducer, ...initial: unknown[]): unknown {
  const length = array.length;
  let index = 0;
  let accumulator: unknown = undefined;
  if (initial.length > 0) {
    accumulator = initial[0];
  } else {
    if (length === 0) throw new TypeError("Reduce of empty array with no initial value");
    accumulator = array[0];
    index = 1;
  }
  for (; index < length && index < array.length; index++) {
    accumulator = reducer(accumulator, array[index], index, array);
  }
  return accumulator;
}

/** `reduceRight(fn)` starts from the last element. */
export function __ntsc_array_reduce_right(array: unknown[], reducer: Reducer, ...initial: unknown[]): unknown {
  let index = array.length - 1;
  let accumulator: unknown = initial[0];
  if (initial.length === 0) {
    if (index < 0) throw new TypeError("Reduce of empty array with no initial value");
    accumulator = array[index];
    index--;
  }
  for (; index >= 0; index--) {
    if (index < array.length) accumulator = reducer(accumulator, array[index], index, array);
  }
  return accumulator;
}

export function __ntsc_array_index_of(array: unknown[], search: unknown, fromIndex?: number): number {
  const length = array.length;
  for (let index = relativeIndex(fromIndex, length, 0); index < length; index++) {
    if (array[index] === search) return index;
  }
  return -1;
}

export function __ntsc_array_last_index_of(array: unknown[], search: unknown, ...from: unknown[]): number {
  const length = array.length;
  let start = length - 1;
  if (from.length > 0) {
    const position = from[0];
    if (typeof position === "number") {
      const integer = position !== position ? 0 : position < 0 ? -Math.floor(-position) : Math.floor(position);
      start = integer < 0 ? length + integer : integer > length - 1 ? length - 1 : integer;
    } else {
      start = 0;
    }
  }
  for (let index = start; index >= 0; index--) {
    if (array[index] === search) return index;
  }
  return -1;
}

/** SameValueZero: `[NaN].includes(NaN)` is true. */
export function __ntsc_array_includes(array: unknown[], search: unknown, fromIndex?: number): boolean {
  const length = array.length;
  const searchIsNaN = search !== search;
  for (let index = relativeIndex(fromIndex, length, 0); index < length; index++) {
    const value = array[index];
    if (value === search || (searchIsNaN && value !== value)) return true;
  }
  return false;
}

export function __ntsc_array_slice(array: unknown[], start?: number, end?: number): unknown[] {
  const length = array.length;
  const from = relativeIndex(start, length, 0);
  const to = relativeIndex(end, length, length);
  const out: unknown[] = [];
  for (let index = from; index < to; index++) __ntsc_array_push_native(out, array[index]);
  return out;
}

/**
 * `xs.entries()` / `xs.keys()` / `xs.values()` as the array they iterate: `[index, value]` pairs, indices,
 * values. A snapshot, not a live view (an element appended during the walk is not visited).
 */
export function __ntsc_array_entries(array: unknown[]): [number, unknown][] {
  const out: [number, unknown][] = [];
  const count = array.length;
  for (let index = 0; index < count; index++) __ntsc_array_push_native(out, [index, array[index]]);
  return out;
}

export function __ntsc_array_keys(array: unknown[]): number[] {
  const out: number[] = [];
  const count = array.length;
  for (let index = 0; index < count; index++) __ntsc_array_push_native(out, index);
  return out;
}

export function __ntsc_array_values(array: unknown[]): unknown[] {
  return __ntsc_array_slice(array);
}

/** Arrays among the items are flattened one level; anything else is appended. */
export function __ntsc_array_concat(array: unknown[], ...items: unknown[]): unknown[] {
  const out: unknown[] = [];
  __ntsc_array_append(out, array);
  const count = items.length;
  for (let index = 0; index < count; index++) {
    const item = items[index];
    if (__ntsc_array_is_array(item)) __ntsc_array_append(out, item);
    else __ntsc_array_push_native(out, item);
  }
  return out;
}

function flattenInto(out: unknown[], array: unknown[], depth: number): void {
  const count = array.length;
  for (let index = 0; index < count; index++) {
    const item = array[index];
    if (depth >= 1 && __ntsc_array_is_array(item)) flattenInto(out, item, depth - 1);
    else __ntsc_array_push_native(out, item);
  }
}

export function __ntsc_array_flat(array: unknown[], depth?: number): unknown[] {
  const out: unknown[] = [];
  flattenInto(out, array, depth === undefined ? 1 : depth);
  return out;
}

export function __ntsc_array_flat_map(array: unknown[], visitor: Visitor, thisArg?: unknown): unknown[] {
  return __ntsc_array_flat(__ntsc_array_map(array, visitor, thisArg));
}

export function __ntsc_array_to_reversed(array: unknown[]): unknown[] {
  return __ntsc_array_reverse(__ntsc_array_slice(array));
}

export function __ntsc_array_to_sorted(array: unknown[], compare?: Comparator): unknown[] {
  return __ntsc_array_sort(__ntsc_array_slice(array), compare);
}

/** `xs.splice(...change)`: `change` is `[start?, count?, ...items]`; without a count, everything from start leaves. */
export function __ntsc_array_splice_list(array: unknown[], change: unknown[]): unknown[] {
  const length = array.length;
  const start = change.length === 0 ? length : relativeIndex(change[0] === undefined ? 0 : change[0], length, 0);
  const asked = change.length < 2 ? length : relativeIndex(change[1], length, 0);
  const count = change[1] !== undefined && Number(change[1]) <= 0 ? 0 : asked > length - start ? length - start : asked;
  const removed = __ntsc_array_slice(array, start, start + count);
  const tail = __ntsc_array_slice(array, start + count);
  while (array.length > start) __ntsc_array_pop_native(array);
  for (let index = 2; index < change.length; index++) __ntsc_array_push_native(array, change[index]);
  __ntsc_array_append(array, tail);
  return removed;
}

export function __ntsc_array_to_spliced(array: unknown[], ...change: unknown[]): unknown[] {
  const out = __ntsc_array_slice(array);
  __ntsc_array_splice_list(out, change);
  return out;
}

export function __ntsc_array_with(array: unknown[], position: number, value: unknown): unknown[] {
  const length = array.length;
  const integer = position !== position ? 0 : position < 0 ? -Math.floor(-position) : Math.floor(position);
  const index = integer < 0 ? length + integer : integer;
  if (index < 0 || index >= length) throw new RangeError("Invalid index : " + position);
  const out = __ntsc_array_slice(array);
  out[index] = value;
  return out;
}

export function __ntsc_array_copy_within(array: unknown[], target: number, start?: number, end?: number): unknown[] {
  const length = array.length;
  const to = relativeIndex(target, length, 0);
  const moved = __ntsc_array_slice(array, start, end);
  for (let index = 0; index < moved.length && to + index < length; index++) array[to + index] = moved[index];
  return array;
}

export function __ntsc_array_reverse(array: unknown[]): unknown[] {
  let low = 0;
  let high = array.length - 1;
  while (low < high) {
    const value = array[low];
    array[low] = array[high];
    array[high] = value;
    low++;
    high--;
  }
  return array;
}

export function __ntsc_array_fill(array: unknown[], value: unknown, start?: number, end?: number): unknown[] {
  const length = array.length;
  const to = relativeIndex(end, length, length);
  for (let index = relativeIndex(start, length, 0); index < to; index++) array[index] = value;
  return array;
}

/** `new Array<T>(n).fill(value)`: one list, made with its values. */
export function __ntsc_array_filled(length: number, value: unknown): unknown[] {
  if (!(length >= 0 && length < 4294967296 && Math.floor(length) === length)) throw new RangeError("Invalid array length");
  const out: unknown[] = [];
  for (let index = 0; index < length; index++) __ntsc_array_push_native(out, value);
  return out;
}

export function __ntsc_array_shift(array: unknown[]): unknown {
  const length = array.length;
  if (length === 0) return undefined;
  const first = array[0];
  for (let index = 1; index < length; index++) array[index - 1] = array[index];
  __ntsc_array_pop_native(array);
  return first;
}

/** `xs.unshift(...items)`: the new length. */
export function __ntsc_array_unshift(array: unknown[], ...items: unknown[]): number {
  const count = items.length;
  if (count === 0) return array.length;
  const length = array.length;
  for (let index = 0; index < count; index++) __ntsc_array_push_native(array, undefined);
  for (let index = length - 1; index >= 0; index--) array[index + count] = array[index];
  for (let index = 0; index < count; index++) array[index] = items[index];
  return array.length;
}

export function __ntsc_array_at(array: unknown[], position?: number): unknown {
  const length = array.length;
  if (typeof position !== "number" || position !== position) return length > 0 ? array[0] : undefined;
  const integer = position < 0 ? -Math.floor(-position) : Math.floor(position);
  const index = integer < 0 ? length + integer : integer;
  return index < 0 || index >= length ? undefined : array[index];
}

type Comparator = (a: unknown, b: unknown) => number;

/** ECMAScript SortCompare: undefined last; the comparator (NaN is 0) or the string order. */
function __ntsc_array_sort_compare(a: unknown, b: unknown, compare: Comparator | undefined): number {
  if (a === undefined && b === undefined) return 0;
  if (a === undefined) return 1;
  if (b === undefined) return -1;
  if (compare !== undefined) {
    const value = +compare(a, b);
    return value !== value ? 0 : value;
  }
  const left = "" + a;
  const right = "" + b;
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/** `xs.sort(compare?)`: in place, stable (merge sort), as ECMAScript asks. */
export function __ntsc_array_sort(array: unknown[], compare?: Comparator): unknown[] {
  const length = array.length;
  if (length < 2) return array;
  let source: unknown[] = [];
  for (let index = 0; index < length; index++) __ntsc_array_push_native(source, array[index]);
  let target: unknown[] = [];
  for (let index = 0; index < length; index++) __ntsc_array_push_native(target, undefined);
  for (let width = 1; width < length; width = width * 2) {
    for (let start = 0; start < length; start = start + width * 2) {
      const middle = start + width < length ? start + width : length;
      const end = start + width * 2 < length ? start + width * 2 : length;
      let left = start;
      let right = middle;
      let out = start;
      while (left < middle && right < end) {
        // `<= 0` keeps equal elements in order (stable).
        if (__ntsc_array_sort_compare(source[left], source[right], compare) <= 0) {
          target[out] = source[left];
          left++;
        } else {
          target[out] = source[right];
          right++;
        }
        out++;
      }
      while (left < middle) {
        target[out] = source[left];
        left++;
        out++;
      }
      while (right < end) {
        target[out] = source[right];
        right++;
        out++;
      }
    }
    const swap = source;
    source = target;
    target = swap;
  }
  for (let index = 0; index < length; index++) array[index] = source[index];
  return array;
}

export function __ntsc_array_find_last(array: unknown[], visitor: Visitor, thisArg?: unknown): unknown {
  for (let index = array.length - 1; index >= 0; index--) {
    if (visitor.call(thisArg, array[index], index, array)) return array[index];
  }
  return undefined;
}

export function __ntsc_array_find_last_index(array: unknown[], visitor: Visitor, thisArg?: unknown): number {
  for (let index = array.length - 1; index >= 0; index--) {
    if (visitor.call(thisArg, array[index], index, array)) return index;
  }
  return -1;
}

/**
 * `Array.from(items, map?)`: an array's or a string's elements, or the
 * indices of an array-like object (`{ length: n }`), each through `map(value,
 * index)` when given.
 */
export function __ntsc_array_from(items: unknown, map?: unknown): unknown[] {
  const out: unknown[] = [];
  const mapper = typeof map === "function" ? (map as (value: unknown, index: number) => unknown) : null;
  if (items === null || items === undefined) throw new TypeError("Array.from requires an array-like object");
  if (__ntsc_array_is_array(items)) {
    const list = items as unknown[];
    for (let index = 0; index < list.length; index++) __ntsc_array_push_native(out, mapper === null ? list[index] : mapper(list[index], index));
    return out;
  }
  if (typeof items === "string") {
    const points = __ntsc_string_code_points(items);
    for (let index = 0; index < points.length; index++) __ntsc_array_push_native(out, mapper === null ? points[index] : mapper(points[index], index));
    return out;
  }
  const length = Number(__ntsc_json_plain_get_property_api(items, "length"));
  const count = length > 0 ? Math.floor(length) : 0;
  for (let index = 0; index < count; index++) {
    const value = __ntsc_json_plain_get_property_api(items, "" + index);
    __ntsc_array_push_native(out, mapper === null ? value : mapper(value, index));
  }
  return out;
}

/** `Array.of(...items)`. */
export function __ntsc_array_of(...items: unknown[]): unknown[] {
  const out: unknown[] = [];
  for (let index = 0; index < items.length; index++) __ntsc_array_push_native(out, items[index]);
  return out;
}

