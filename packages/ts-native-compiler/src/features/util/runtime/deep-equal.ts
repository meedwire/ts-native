/** `util.isDeepStrictEqual`, woven only when a source imports it. The answers are Node's (lib/internal/util/comparisons.js). */
import { mem } from "native:mem";
import { __ntsc_json_plain_get_index_api, __ntsc_mem_value_address_native } from "native:ts";
import {
  __NTSC_BRAND_ARRAY, __NTSC_BRAND_ARRAY_BUFFER, __NTSC_BRAND_DATA_VIEW, __NTSC_BRAND_DATE, __NTSC_BRAND_ERROR, __NTSC_BRAND_FUNCTION, __NTSC_BRAND_MAP,
  __NTSC_BRAND_PRIMITIVE, __NTSC_BRAND_PROMISE, __NTSC_BRAND_REGEXP, __NTSC_BRAND_SET, __NTSC_BRAND_TYPED_ARRAY, __ntsc_util_brand, __ntsc_util_field,
} from "./brand.ts";

/** The bit that `Object.create(null)` leaves before the object (globals/runtime/prototype.ts). */
const __NTSC_DEEP_NULL_PROTOTYPE = 2;

/** SameValueZero, for the keys that are not objects. */
function __ntsc_deep_same_key(a: unknown, b: unknown): boolean {
  return a === b || (typeof a === "number" && typeof b === "number" && a !== a && b !== b);
}

/** Where `key`, whose hash is `hash`, is in the Map or the Set `table`; -1 when it is not. Both keep the same table (map/runtime/index.ts). */
function __ntsc_deep_find(table: unknown, keys: unknown[], key: unknown, hash: number): number {
  const hashes = __ntsc_util_field<number[]>(table, "__hashes"), index = __ntsc_util_field<number[]>(table, "__index");
  if (index.length === 0) {
    for (let at = 0; at < keys.length; at++) if (hashes[at] === hash && __ntsc_deep_same_key(keys[at], key)) return at;
    return -1;
  }
  const mask = index.length - 1;
  for (let slot = hash & mask; index[slot] !== 0; slot = (slot + 1) & mask) {
    const at = index[slot]! - 1;
    if (at >= 0 && hashes[at] === hash && __ntsc_deep_same_key(keys[at], key)) return at;
  }
  return -1;
}

/** The pairs being compared, outermost first: one met again inside itself is a cycle, equal as far as it is known. */
function __ntsc_deep_table(a: unknown, b: unknown, isMap: boolean, open: unknown[]): boolean {
  if (__ntsc_util_field<number>(a, "size") !== __ntsc_util_field<number>(b, "size")) return false;
  const name = isMap ? "__keys" : "__values";
  const keysA = __ntsc_util_field<unknown[]>(a, name), keysB = __ntsc_util_field<unknown[]>(b, name);
  const hashesA = __ntsc_util_field<number[]>(a, "__hashes"), hashesB = __ntsc_util_field<number[]>(b, "__hashes");
  const valuesA = isMap ? __ntsc_util_field<unknown[]>(a, "__values") : keysA, valuesB = isMap ? __ntsc_util_field<unknown[]>(b, "__values") : keysB;
  // The objects of `a` that are not in `b` themselves: each needs an equal one there that no other took.
  const loose: number[] = [];
  const taken: boolean[] = [];
  for (let at = 0; at < keysB.length; at++) taken.push(false);
  for (let at = 0; at < keysA.length; at++) {
    if (hashesA[at]! < 0) continue;
    const key = keysA[at], found = __ntsc_deep_find(b, keysB, key, hashesA[at]!);
    if (found < 0) {
      if (typeof key !== "object" || key === null) return false;
      loose.push(at);
    } else {
      if (isMap && !__ntsc_deep_equal(valuesA[at], valuesB[found], open)) return false;
      taken[found] = true;
    }
  }
  for (let one = 0; one < loose.length; one++) {
    const at = loose[one]!;
    let match = -1;
    for (let other = 0; other < keysB.length && match < 0; other++) {
      const key = keysB[other];
      if (taken[other] || hashesB[other]! < 0 || typeof key !== "object" || key === null) continue;
      if (__ntsc_deep_equal(keysA[at], key, open) && (!isMap || __ntsc_deep_equal(valuesA[at], valuesB[other], open))) match = other;
    }
    if (match < 0) return false;
    taken[match] = true;
  }
  return true;
}

function __ntsc_deep_bytes(a: unknown, b: unknown): boolean {
  const length = __ntsc_util_field<number>(a, "byteLength");
  if (length !== __ntsc_util_field<number>(b, "byteLength")) return false;
  const left = __ntsc_util_field<number>(a, "__ntsc_address"), right = __ntsc_util_field<number>(b, "__ntsc_address");
  for (let at = 0; at < length; at++) if (mem.readU8(left, at) !== mem.readU8(right, at)) return false;
  return true;
}

function __ntsc_deep_keys(a: unknown, b: unknown, open: unknown[]): boolean {
  const keysA = Object.keys(a as object), keysB = Object.keys(b as object);
  if (keysA.length !== keysB.length) return false;
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  for (let at = 0; at < keysB.length; at++) {
    const key = keysB[at]!;
    if (keysA[at] !== key && keysA.indexOf(key) < 0) return false;
    if (!__ntsc_deep_equal(left[key], right[key], open)) return false;
  }
  return true;
}

function __ntsc_deep_inside(a: unknown, b: unknown, brand: number, open: unknown[]): boolean {
  if (brand === __NTSC_BRAND_ARRAY) {
    const length = (a as unknown[]).length;
    if (length !== (b as unknown[]).length) return false;
    for (let at = 0; at < length; at++) if (!__ntsc_deep_equal(__ntsc_json_plain_get_index_api(a, at), __ntsc_json_plain_get_index_api(b, at), open)) return false;
    return true;
  }
  if (brand === __NTSC_BRAND_MAP || brand === __NTSC_BRAND_SET) return __ntsc_deep_table(a, b, brand === __NTSC_BRAND_MAP, open);
  if (brand === __NTSC_BRAND_ERROR) {
    const left = a as Error, right = b as Error;
    if (left.message !== right.message || left.name !== right.name) return false;
  }
  return __ntsc_deep_keys(a, b, open);
}

function __ntsc_deep_equal(a: unknown, b: unknown, open: unknown[]): boolean {
  if (typeof a === "number" && typeof b === "number") return a === b ? a !== 0 || 1 / a === 1 / b : a !== a && b !== b;
  if (a === b) return true;
  const brand = __ntsc_util_brand(a);
  if (brand === __NTSC_BRAND_PRIMITIVE || brand === __NTSC_BRAND_FUNCTION || brand !== __ntsc_util_brand(b)) return false;
  // Two promises have nothing to compare: equal, as in Node.
  if (brand === __NTSC_BRAND_PROMISE) return true;
  if (brand !== __NTSC_BRAND_ARRAY) {
    if (__ntsc_util_field<unknown>(a, "__class") !== __ntsc_util_field<unknown>(b, "__class")) return false;
    const before = mem.readU8(__ntsc_mem_value_address_native(a) - 48, 0) ^ mem.readU8(__ntsc_mem_value_address_native(b) - 48, 0);
    if ((before & __NTSC_DEEP_NULL_PROTOTYPE) !== 0) return false;
  }
  if (brand === __NTSC_BRAND_DATE) {
    // An invalid date is not equal to another one, as NaN is not.
    return __ntsc_util_field<boolean>(a, "__ntsc_date_valid") && __ntsc_util_field<boolean>(b, "__ntsc_date_valid") &&
      __ntsc_util_field<number>(a, "__ntsc_date_ms") === __ntsc_util_field<number>(b, "__ntsc_date_ms");
  }
  if (brand === __NTSC_BRAND_REGEXP) {
    return __ntsc_util_field<string>(a, "source") === __ntsc_util_field<string>(b, "source") && __ntsc_util_field<string>(a, "flags") === __ntsc_util_field<string>(b, "flags") &&
      __ntsc_util_field<number>(a, "lastIndex") === __ntsc_util_field<number>(b, "lastIndex");
  }
  if (brand === __NTSC_BRAND_TYPED_ARRAY) return __ntsc_util_field<number>(a, "__ntsc_kind") === __ntsc_util_field<number>(b, "__ntsc_kind") && __ntsc_deep_bytes(a, b);
  if (brand === __NTSC_BRAND_DATA_VIEW || brand === __NTSC_BRAND_ARRAY_BUFFER) return __ntsc_deep_bytes(a, b);
  for (let at = 0; at < open.length; at += 2) if (open[at] === a && open[at + 1] === b) return true;
  open.push(a, b);
  const equal = __ntsc_deep_inside(a, b, brand, open);
  open.pop();
  open.pop();
  return equal;
}

export function __ntsc_util_isDeepStrictEqual(a: unknown, b: unknown): boolean {
  return __ntsc_deep_equal(a, b, []);
}

export { __ntsc_util_isDeepStrictEqual as isDeepStrictEqual };
