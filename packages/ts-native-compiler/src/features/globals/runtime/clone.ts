/**
 * `structuredClone(value)`, woven only when a source calls it: the value goes out as a message and comes back, as it goes from one thread to another
 * (features/threads/runtime/message.ts), so shared references and cycles stay. What the types do not let through is refused when compiling
 * (strict/library-forms.ts); a function or an instance of a class hidden behind a wider type is refused here.
 */
import { __ntsc_json_plain_get_property_api, __ntsc_mem_value_address_native } from "native:ts";
import { foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import "./clone-words.ts";

const __ntsc_clone_c = foreign.lib("c");
const __ntsc_clone_pack = __ntsc_clone_c.fn<(array: ptr) => ptr>("ntsc_clone_pack");
const __ntsc_clone_unpack = __ntsc_clone_c.fn<(message: ptr, array: ptr, all: usize) => void>("ntsc_clone_unpack");

/** The hash of an object as the key of a Map or a Set (map/runtime/index.ts, set/runtime/index.ts): by its address, so the copy has another one. */
function __ntsc_clone_hash(key: unknown): number {
  const h = (__ntsc_mem_value_address_native(key) % 1073741824) >> 3, x = (h * 40503) % 1073741824;
  return x ^ (x >> 15);
}

/** Puts the keys that are objects where the Map or the Set of the copy looks for them. */
function __ntsc_clone_rehash(value: unknown): void {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return;
  const isMap = "__ntsc_map_kind" in value;
  if (!isMap && !("__ntsc_set_kind" in value)) return;
  const keys = __ntsc_json_plain_get_property_api<unknown[]>(value, isMap ? "__keys" : "__values");
  const hashes = __ntsc_json_plain_get_property_api<number[]>(value, "__hashes");
  const index = __ntsc_json_plain_get_property_api<number[]>(value, "__index");
  for (let at = 0; at < keys.length; at++) {
    const key = keys[at];
    if (hashes[at]! >= 0 && typeof key === "object" && key !== null) hashes[at] = __ntsc_clone_hash(key);
  }
  if (index.length === 0) return;
  for (let slot = 0; slot < index.length; slot++) index[slot] = 0;
  const mask = index.length - 1;
  for (let at = 0; at < hashes.length; at++) {
    const hash = hashes[at]!;
    if (hash < 0) continue;
    let slot = hash & mask;
    while (index[slot]! > 0) slot = (slot + 1) & mask;
    index[slot] = at + 1;
  }
}

/** `keyed`: the value may hold a Map or a Set whose keys are objects. */
export function __ntsc_structured_clone(value: unknown, keyed: boolean): unknown {
  if (typeof value === "function") throw new TypeError("structuredClone: a function could not be cloned");
  if (typeof value !== "object" || value === null) return value;
  const made: unknown[] = [value];
  const message = __ntsc_clone_pack(__ntsc_mem_value_address_native(made));
  if (message === 1) throw new RangeError("structuredClone: out of memory");
  if (message < 8) throw new TypeError("structuredClone: a function, a symbol or an instance of a class could not be cloned");
  __ntsc_clone_unpack(message, __ntsc_mem_value_address_native(made), keyed ? 1 : 0);
  // With `keyed`, all the objects of the copy, the root first.
  if (keyed) for (let at = 0; at < made.length; at++) __ntsc_clone_rehash(made[at]);
  return made[0];
}
