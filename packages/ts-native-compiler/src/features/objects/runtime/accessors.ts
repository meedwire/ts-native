/**
 * `get b()` and `set b(v)` of an object literal, reached by the name `b`.
 *
 * The literal keeps the two functions in neighbouring slots, `__ntsc_get_b` and `__ntsc_set_b` (undefined for the
 * one that is not written). In its shape descriptor the first says "b" to what lists the keys, and the second has
 * no key object. The property helpers come here after no slot answered to the name itself (llvm/emitter/runtime-core.ts).
 */
import { abi, foreign } from "native:ffi";
import type { ptr } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_mem_value_address_native } from "native:ts";
import "./accessor-pair.ts";

const __ntsc_accessor_slots = foreign.lib("c").fn<(object: ptr, key: ptr) => ptr>("ntsc_object_accessor_slots");

@abi("value")
function ntsc_object_accessor_get(object: unknown, getter: ((this: unknown) => unknown) | undefined): unknown {
  return getter === undefined ? undefined : getter.call(object);
}

@abi("value")
function ntsc_object_accessor_set(object: unknown, setter: (this: unknown, value: unknown) => void, value: unknown): void {
  setter.call(object, value);
}

/** A write to a name that has only a getter. */
@abi("value")
function ntsc_object_accessor_no_setter(key: string): void {
  throw new TypeError(`Cannot set property ${key} of #<Object> which has only a getter`);
}

/** `delete object[key]`: a pair without its two functions answers to no name, and `remove` does the rest (`expando.ts`, woven with every `delete`). */
export function __ntsc_object_accessor_delete(target: unknown, key: unknown, remove: (target: unknown, key: unknown) => boolean): boolean {
  if (typeof target === "object" && target !== null) {
    const objectAddress = __ntsc_mem_value_address_native(target), name = "" + key;
    // Heap kind 1 is an object, the only one with a shape.
    const pair = mem.readUsize(objectAddress, 0) === 1 ? __ntsc_accessor_slots(objectAddress, mem.readUsize(__ntsc_mem_value_address_native(name), 40)) : 0;
    if (pair !== 0) {
      mem.writeUsize(pair, 0, 2);
      mem.writeUsize(pair, 8, 2);
    }
  }
  return remove(target, key);
}
