/**
 * `Object.freeze`, woven only when a source of the program calls it. The mark is the lowest bit of the size that the collector
 * keeps before the object (runtime/gc/constants.ts, NTSC_HEADER_OFF_SIZE): the size is a multiple of eight and is only read in words
 * (`>> 3`), so the mark costs nothing to who does not freeze. Each write of the program then asks here first (parser/frozen-writes.ts);
 * what the runtime keeps inside of a Map, a Set or a Date would still change, as in JavaScript, so their types are refused (strict/library-forms.ts).
 */
import { __ntsc_json_object_keys_api, __ntsc_json_plain_get_property_api, __ntsc_mem_value_address_native } from "native:ts";
import { mem } from "native:mem";

/** From the object back to the size in its allocation header (a header of 56 bytes, the size at 8). */
const __NTSC_FROZEN_BACK = 48;

/** The kinds of the heap whose value is an object with properties: object, list and error. */
function __ntsc_frozen_holds(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const kind = mem.readUsize(__ntsc_mem_value_address_native(value), 0);
  return kind === 1 || kind === 2 || kind === 4;
}

function __ntsc_frozen_is(value: unknown): boolean {
  return __ntsc_frozen_holds(value) && (mem.readU8(__ntsc_mem_value_address_native(value) - __NTSC_FROZEN_BACK, 0) & 1) !== 0;
}

export function __ntsc_object_freeze(value: unknown): unknown {
  if (typeof value === "function") throw new TypeError("Object.freeze of a function is not supported by ts-native");
  if (!__ntsc_frozen_holds(value)) return value;
  if (typeof __ntsc_json_plain_get_property_api<unknown>(value, "BYTES_PER_ELEMENT") === "number") throw new TypeError("Cannot freeze array buffer views with elements");
  const at = __ntsc_mem_value_address_native(value) - __NTSC_FROZEN_BACK;
  mem.writeU8(at, 0, mem.readU8(at, 0) | 1);
  return value;
}

/** `holder.k = value`: gives back the value, or throws. */
export function __ntsc_frozen_write(holder: unknown, value: unknown): unknown {
  // The mark first: it is there in no other write.
  if (typeof holder === "object" && holder !== null && (mem.readU8(__ntsc_mem_value_address_native(holder) - __NTSC_FROZEN_BACK, 0) & 1) !== 0 && __ntsc_frozen_holds(holder)) {
    throw new TypeError("Cannot assign to read only property of a frozen object");
  }
  return value;
}

/** A method that writes in the list itself. One that has fewer than `least` elements to move writes nothing. */
export function __ntsc_frozen_list(list: unknown[], least: number, value: unknown): unknown {
  if (list.length >= least && __ntsc_frozen_is(list)) throw new TypeError("Cannot change a frozen list");
  return value;
}

/** The keys of a type come with the optional ones that the object does not have. */
function __ntsc_frozen_has(holder: unknown, key: string | null): boolean {
  const keys = __ntsc_json_object_keys_api(holder), record = holder as Record<string, unknown>;
  for (let index = 0; index < keys.length; index++) if ((key === null || keys[index] === key) && keys[index]! in record) return true;
  return false;
}

/** `delete holder[key]`: a key that is not there may be deleted. */
export function __ntsc_frozen_delete(holder: unknown, key: string): void {
  if (__ntsc_frozen_is(holder) && __ntsc_frozen_has(holder, "" + key)) throw new TypeError("Cannot delete property of a frozen object");
}

/** A source of `Object.assign(target, source)`: one without keys writes nothing. */
export function __ntsc_frozen_source(target: unknown, source: unknown): unknown {
  if (source !== null && source !== undefined && __ntsc_frozen_is(target) && __ntsc_frozen_has(source, null)) {
    throw new TypeError("Cannot assign to read only property of a frozen object");
  }
  return source;
}
