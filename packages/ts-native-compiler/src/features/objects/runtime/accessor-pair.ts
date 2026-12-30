/**
 * Finds the `get`/`set` pair of an object literal by its name (see `accessors.ts`). In the raw lane: every read and write
 * of such a name by a type that has a field comes here.
 */
import { abi, type ptr } from "native:ffi";
import { mem } from "native:mem";

"use raw";

/** The two NUL-terminated texts are equal; a name of the program is most often one text only. */
function ntsc_accessor_same_text(one: number, other: number): number {
  if (one === other) return 1;
  let index = 0;
  while (mem.readU8(one, index) === mem.readU8(other, index)) {
    if (mem.readU8(one, index) === 0) return 1;
    index += 1;
  }
  return 0;
}

/** The entry of the getter in the shape, or 0. The one that has no key object after it, as the setter has none; a private name has none too, and what is before it is not `key`, which no slot has. */
function ntsc_accessor_entry(object: number, key: number): number {
  const word = mem.wordBytes();
  const shape = mem.readUsize(object, 2 * word);
  if (shape === 0) return 0;
  const last = shape + word + (mem.readUsize(shape, 0) - 1) * 2 * word;
  for (let entry = shape + word; entry < last; entry += 2 * word) {
    if (mem.readUsize(entry, 3 * word) !== 0) continue;
    const name = mem.readUsize(entry, word);
    if (name !== 0 && ntsc_accessor_same_text(mem.readUsize(name, 40), key) !== 0) return entry;
  }
  return 0;
}

/** Where the object keeps the getter of `key`, with the setter 8 bytes after; 0 without the pair, or with one that was deleted. */
function ntsc_accessor_slots(object: number, key: number): number {
  const entry = ntsc_accessor_entry(object, key);
  if (entry === 0) return 0;
  const word = mem.wordBytes();
  const index = (entry - mem.readUsize(object, 2 * word) - word) / (2 * word);
  const pair = object + 32 + (mem.readUsize(object, word) + index) * 8;
  // 2 is the word of `undefined`.
  return mem.readUsize(pair, 0) === 2 && mem.readUsize(pair, 8) === 2 ? 0 : pair;
}

/** For the property helpers. */
@abi("value", "raw-param", "raw-return")
function ntsc_object_accessor_pair(object: number, key: number): number { return ntsc_accessor_slots(object, key); }

/** For `accessors.ts`, which calls it by its C name. */
function ntsc_object_accessor_slots(object: ptr, key: ptr): ptr { return ntsc_accessor_slots(object, key); }
abi.c(ntsc_object_accessor_slots);

/** The text of `key`, for an error. */
@abi("value", "raw-param", "raw-return")
function ntsc_object_accessor_name(object: number, key: number): number {
  return mem.readUsize(ntsc_accessor_entry(object, key), mem.wordBytes());
}
