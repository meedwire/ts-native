/**
 * Properties added to an object after it was created (`o.k = v` / `o[k] = v`
 * for a key its shape does not have), as in JavaScript.
 *
 * The object keeps its address and its inline slots; its header's shape is
 * replaced by a descriptor of its own, in the shape descriptor format, that lists
 * the inline keys and then the added ones:
 *
 *   descriptor - 32  not 0 once a place of the program learned this address (llvm/emitter/runtime-core.ts, emitPropertyProbe)
 *   descriptor - 24  the block of the descriptor this one replaced, or 0
 *   descriptor - 16  magic word (__NTSC_EXPANDO_MAGIC), the mark of an own descriptor
 *   descriptor - 8   external values (one Value word per added key); the word before them is the buffer they outgrew, or 0
 *   descriptor + 0   key count
 *   descriptor + 8   (keyPtr, keyObject) per key
 *   after the keys   presence table pointer, then the table: (wordOffset, bit)
 *                    per key, -1 for keys without a presence bit
 *
 * A key whose index is at least the header's slot count lives in the external
 * values; the property helpers read and write it there. The blocks are malloc
 * memory. The collector finds a descriptor by the magic word: it marks the key
 * strings and the external values of a live object (runtime/gc/kernel.ts,
 * ntsc_gc_mark_expando) and, when the object dies, leaves its descriptor in a
 * list, from which the next descriptors to be built give the memory back.
 *
 * What was replaced waits for the death of the object: a loop over the keys may
 * still be reading it. While a descriptor lives, a (shape, key) -> index that
 * was remembered stays right, because a new key either goes after the others or
 * builds another descriptor. Before the first address goes back, the table of
 * known names is emptied. A place that reads or writes a constant name learns
 * one address and keeps it, so a descriptor that was learned never goes back:
 * at most one for each such place.
 */
import { abi, foreign } from "native:ffi";
import type { usize } from "native:ffi";
import { mem } from "native:mem";
import { stringFromByte } from "native:string";
import { __ntsc_array_is_array, __ntsc_array_push_native, __ntsc_json_plain_set_property_api, __ntsc_mem_value_address_native, __ntsc_string_byte_length_native } from "native:ts";

const __ntsc_expando_libc = foreign.lib("c");
const __ntsc_expando_malloc = __ntsc_expando_libc.fn<(size: usize) => usize>("malloc");
const __ntsc_expando_free = __ntsc_expando_libc.fn<(address: usize) => void>("free");
const __ntsc_expando_take_dead = __ntsc_expando_libc.fn<() => usize>("ntsc_gc_expando_take");

const __NTSC_EXPANDO_UNDEFINED_WORD = 2;

// Marks a descriptor this runtime built (descriptor - 16). The collector of a
// shared build reads it to tell an object's own descriptor from a static shape
// before it marks the key strings and the external values the descriptor holds
// (runtime/gc/kernel.ts, ntsc_gc_mark_expando; keep both numbers equal).
const __NTSC_EXPANDO_MAGIC = 87395438548312;

/** The size of the table of known names of the property helpers (llvm/emitter/runtime-core.ts, GETPROP_IC_TABLE_BYTES). */
const __NTSC_EXPANDO_KNOWN_NAMES_BYTES = 65536;

// Descriptors of dead objects, linked by the word where their magic was.
let __ntsc_expando_dead = 0;
let __ntsc_expando_has_dead = false;

function __ntsc_expando_forget_names(): void {
  mem.fill(foreign.symbolAddress("_ntsc_getprop_ic"), 0, __NTSC_EXPANDO_KNOWN_NAMES_BYTES);
}

/** Gives back the memory of a few dead objects: a new descriptor pays for more than one, and never for all of them. */
function __ntsc_expando_give_back(): void {
  const word = mem.wordBytes();
  if (!__ntsc_expando_has_dead) {
    __ntsc_expando_dead = __ntsc_expando_take_dead();
    if (__ntsc_expando_dead === 0) return;
    __ntsc_expando_has_dead = true;
    // From here on an address may come back as another object's.
    __ntsc_expando_forget_names();
  }
  let budget = 4;
  while (__ntsc_expando_dead !== 0 && budget > 0) {
    const descriptor = __ntsc_expando_dead;
    __ntsc_expando_dead = mem.readUsize(descriptor - 2 * word, 0);
    let values = mem.readUsize(descriptor - word, 0);
    while (values !== 0) {
      const outgrown = mem.readUsize(values - word, 0);
      __ntsc_expando_free(values - word);
      values = outgrown;
    }
    let block = descriptor - 4 * word;
    while (block !== 0) {
      const replaced = mem.readUsize(block, word);
      if (mem.readUsize(block, 0) === 0) __ntsc_expando_free(block);
      block = replaced;
    }
    budget -= 1;
  }
  __ntsc_expando_has_dead = __ntsc_expando_dead !== 0;
}

/** Room for a descriptor of `capacity` keys that takes the place of `replaced` (0: a static shape or none). */
function __ntsc_expando_new_descriptor(capacity: usize, replaced: usize): number {
  __ntsc_expando_give_back();
  const word = mem.wordBytes();
  const entriesBytes = capacity * 2 * word;
  const block = __ntsc_expando_malloc(5 * word + entriesBytes + word + entriesBytes);
  mem.writeUsize(block, 0, 0);
  mem.writeUsize(block, word, replaced === 0 ? 0 : replaced - 4 * word);
  mem.writeUsize(block, 2 * word, __NTSC_EXPANDO_MAGIC);
  mem.writeUsize(block, 3 * word, replaced === 0 ? 0 : mem.readUsize(replaced - word, 0));
  return block + 4 * word;
}

function __ntsc_expando_is_own(shape: usize): boolean {
  return shape !== 0 && mem.readUsize(shape - 2 * mem.wordBytes(), 0) === __NTSC_EXPANDO_MAGIC;
}

function __ntsc_expando_key_length(keyAddress: usize): number {
  let length = 0;
  while (mem.readU8(keyAddress, length) !== 0) length += 1;
  return length;
}

/** Capacity (entries, or external values) of a block holding `count` of them: a power of two, at least 4. */
function __ntsc_expando_capacity(count: usize): number {
  let capacity = 4;
  while (capacity < count) capacity *= 2;
  return capacity;
}

// Keys are interned: the same key bytes always map to the same malloc copy and
// the same string object, so adding a key already seen allocates nothing. The
// strings live in a module-level array (a collector root). What the search reads
// is malloc memory: a record per key, and a table from a hash of the bytes to
// the record, whose size is a power of two.
//
//   record + 0      the NUL-terminated copy of the bytes
//   record + word   the string object
//   record + 2 word the hash
let __ntsc_expando_key_texts: string[] = [];
let __ntsc_expando_key_table = 0;
let __ntsc_expando_key_mask = 0;
let __ntsc_expando_key_count = 0;

function __ntsc_expando_key_hash(keyAddress: usize, length: usize): number {
  let hash = 5381;
  let index = 0;
  while (index < length) {
    hash = (hash * 33 + mem.readU8(keyAddress, index)) & 1073741823;
    index += 1;
  }
  return hash;
}

/** The record of the key, or 0. */
function __ntsc_expando_key_find(keyAddress: usize, length: usize, hash: usize): number {
  if (__ntsc_expando_key_table === 0) return 0;
  const word = mem.wordBytes();
  let slot = hash & __ntsc_expando_key_mask;
  let record = mem.readUsize(__ntsc_expando_key_table, slot * word);
  while (record !== 0) {
    if (mem.readUsize(record, 2 * word) === hash && __ntsc_expando_key_equals(mem.readUsize(record, 0), keyAddress, length)) return record;
    slot = (slot + 1) & __ntsc_expando_key_mask;
    record = mem.readUsize(__ntsc_expando_key_table, slot * word);
  }
  return 0;
}

function __ntsc_expando_key_place(table: usize, mask: usize, record: usize): void {
  const word = mem.wordBytes();
  let slot = mem.readUsize(record, 2 * word) & mask;
  while (mem.readUsize(table, slot * word) !== 0) slot = (slot + 1) & mask;
  mem.writeUsize(table, slot * word, record);
}

/** A table at least twice the number of keys, with the ones there are and `record`. */
function __ntsc_expando_key_store(record: usize): void {
  const word = mem.wordBytes();
  const old = __ntsc_expando_key_table;
  const oldSize = old === 0 ? 0 : __ntsc_expando_key_mask + 1;
  if ((__ntsc_expando_key_count + 1) * 2 > oldSize) {
    const size = oldSize === 0 ? 64 : oldSize * 2;
    const table = __ntsc_expando_malloc(size * word);
    mem.fill(table, 0, size * word);
    let slot = 0;
    while (slot < oldSize) {
      const kept = mem.readUsize(old, slot * word);
      if (kept !== 0) __ntsc_expando_key_place(table, size - 1, kept);
      slot += 1;
    }
    __ntsc_expando_key_table = table;
    __ntsc_expando_key_mask = size - 1;
    if (old !== 0) __ntsc_expando_free(old);
  }
  __ntsc_expando_key_place(__ntsc_expando_key_table, __ntsc_expando_key_mask, record);
  __ntsc_expando_key_count += 1;
}

/** The record of a key not seen before: a private NUL-terminated copy, and a string object for Object.keys. */
function __ntsc_expando_key_make(keyAddress: usize, length: usize, hash: usize): number {
  const word = mem.wordBytes();
  if (__ntsc_expando_key_table === 0) __ntsc_expando_key_texts = [];
  let keyText = "";
  let position = 0;
  while (position < length) {
    keyText = keyText + stringFromByte(mem.readU8(keyAddress, position));
    position += 1;
  }
  __ntsc_expando_key_texts.push(keyText);
  const record = __ntsc_expando_malloc(3 * word + length + 1);
  const keyCopy = record + 3 * word;
  mem.copy(keyCopy, keyAddress, length + 1);
  mem.writeUsize(record, 0, keyCopy);
  mem.writeUsize(record, word, __ntsc_mem_value_address_native(keyText));
  mem.writeUsize(record, 2 * word, hash);
  __ntsc_expando_key_store(record);
  return record;
}

/** The record of the NUL-terminated key at `keyAddress` (made when new). */
function __ntsc_expando_intern(keyAddress: usize, length: usize): number {
  const hash = __ntsc_expando_key_hash(keyAddress, length);
  const found = __ntsc_expando_key_find(keyAddress, length, hash);
  return found !== 0 ? found : __ntsc_expando_key_make(keyAddress, length, hash);
}

/**
 * Makes room for external value number `external` (0-based) of the descriptor's
 * object and stores undefined there. The buffer grows geometrically.
 */
function __ntsc_expando_grow_externals(descriptor: usize, external: usize): void {
  const word = mem.wordBytes();
  let values = mem.readUsize(descriptor - word, 0);
  if (values === 0 || external >= __ntsc_expando_capacity(external)) {
    const block = __ntsc_expando_malloc((__ntsc_expando_capacity(external + 1) + 1) * word);
    mem.writeUsize(block, 0, values);
    const grown = block + word;
    if (values !== 0 && external > 0) mem.copy(grown, values, external * word);
    values = grown;
    mem.writeUsize(descriptor - word, 0, values);
  }
  mem.writeUsize(values, external * word, __NTSC_EXPANDO_UNDEFINED_WORD);
}

/**
 * Adds `key` (a NUL-terminated byte string) to the object at `objectAddress` and
 * returns its index in the object's descriptor; the caller stores the value.
 * An own descriptor with spare capacity (and no presence table) takes the key in
 * place: its entries only grow, so a cached (shape, key) -> index stays right.
 * Otherwise a descriptor with twice the capacity is built.
 */
function __ntsc_expando_add_key(objectAddress: usize, keyAddress: usize): number {
  const word = mem.wordBytes();
  const shape = mem.readUsize(objectAddress, 2 * word);
  const inline = mem.readUsize(objectAddress, 3 * word);
  const count = shape === 0 ? 0 : mem.readUsize(shape, 0);
  const oldPresence = shape === 0 ? 0 : mem.readUsize(shape, word + count * 2 * word);

  const key = __ntsc_expando_intern(keyAddress, __ntsc_expando_key_length(keyAddress));
  const keyCopy = mem.readUsize(key, 0);
  const keyObject = mem.readUsize(key, word);

  const own = __ntsc_expando_is_own(shape);
  if (own && oldPresence === 0 && count < __ntsc_expando_capacity(count)) {
    mem.writeUsize(shape, word + count * 2 * word, keyCopy);
    mem.writeUsize(shape, word + count * 2 * word + word, keyObject);
    mem.writeUsize(shape, word + (count + 1) * 2 * word, 0);
    if (count >= inline) __ntsc_expando_grow_externals(shape, count - inline);
    mem.writeUsize(shape, 0, count + 1);
    return count;
  }

  const nextCount = count + 1;
  const capacity = __ntsc_expando_capacity(nextCount);
  const entriesBytes = capacity * 2 * word;
  const descriptor = __ntsc_expando_new_descriptor(capacity, own ? shape : 0);
  mem.writeUsize(descriptor, 0, nextCount);
  if (count > 0) mem.copy(descriptor + word, shape + word, count * 2 * word);
  mem.writeUsize(descriptor, word + count * 2 * word, keyCopy);
  mem.writeUsize(descriptor, word + count * 2 * word + word, keyObject);

  // Presence: kept only when the old shape had one; added keys have none (-1).
  const presenceSlot = word + nextCount * 2 * word;
  if (oldPresence === 0) {
    mem.writeUsize(descriptor, presenceSlot, 0);
  } else {
    const table = descriptor + word + entriesBytes + word;
    mem.copy(table, oldPresence, count * 2 * word);
    mem.writeUsize(table, count * 2 * word, -1);
    mem.writeUsize(table, count * 2 * word + word, 0);
    mem.writeUsize(descriptor, presenceSlot, table);
  }

  // External values: the existing ones, then the new key's, undefined. With
  // fewer keys than inline slots the new key takes the next inline slot and
  // there are no external values yet. A static shape has none to carry over.
  if (count >= inline) __ntsc_expando_grow_externals(descriptor, count - inline);

  mem.writeUsize(objectAddress, 2 * word, descriptor);
  return count;
}

// What the property helpers call, by name.
@abi("value")
function ntsc_object_add_key_runtime(objectAddress: number, keyAddress: number): number {
  return __ntsc_expando_add_key(objectAddress, keyAddress);
}

/** The NUL-terminated key at `keyAddress` equals the `length` bytes at `bytes`. */
function __ntsc_expando_key_equals(keyAddress: usize, bytes: usize, length: usize): boolean {
  let index = 0;
  while (index < length) {
    if (mem.readU8(keyAddress, index) !== mem.readU8(bytes, index)) return false;
    index += 1;
  }
  return mem.readU8(keyAddress, length) === 0;
}

/** Where the value of key `index` lives: its inline slot or its external word. */
function __ntsc_expando_value_address(objectAddress: usize, shape: usize, index: usize): number {
  const word = mem.wordBytes();
  const inline = mem.readUsize(objectAddress, 3 * word);
  if (index < inline) return objectAddress + 32 + (mem.readUsize(objectAddress, word) + index) * 8;
  return mem.readUsize(shape - word, 0) + (index - inline) * word;
}

/**
 * `delete object[key]` (KNOWN_ISSUES §114). A key added at run time (in the
 * object's own descriptor, past its inline slots) is removed: a new descriptor
 * without it, the later values moved down one place. A typed layout's optional
 * field loses its presence bit. A key of the object's static shape keeps its
 * slot with an undefined value (code compiled against that shape reads it by
 * position). Returns 1 when the key is gone, 0 when it only became undefined.
 */
function __ntsc_object_delete_key(objectAddress: usize, keyAddress: usize, keyLength: usize): number {
  const word = mem.wordBytes();
  const shape = mem.readUsize(objectAddress, 2 * word);
  if (shape === 0) return 1;
  const count = mem.readUsize(shape, 0);
  let found = -1;
  let index = 0;
  while (index < count) {
    if (__ntsc_expando_key_equals(mem.readUsize(shape, word + index * 2 * word), keyAddress, keyLength)) {
      found = index;
      break;
    }
    index += 1;
  }
  if (found < 0) return 1;
  const presence = mem.readUsize(shape, word + count * 2 * word);
  if (presence !== 0) {
    const wordOffset = mem.readUsize(presence, found * 2 * word);
    // wordOffset is a byte offset into the object; -1 means no bit.
    if (wordOffset >= 0 && wordOffset < 1073741824) {
      // The bit's byte (little-endian on every target), so no 64-bit arithmetic.
      const bit = mem.readUsize(presence, found * 2 * word + word);
      const byteOffset = wordOffset + (bit >> 3);
      const flags = mem.readU8(objectAddress, byteOffset);
      mem.writeU8(objectAddress, byteOffset, flags & ~(1 << (bit & 7)));
      mem.writeUsize(__ntsc_expando_value_address(objectAddress, shape, found), 0, __NTSC_EXPANDO_UNDEFINED_WORD);
      return 1;
    }
  }
  // An inline key keeps its slot: code compiled against the object's first
  // shape may read it by position. Only added (external) keys are compacted.
  if (found < mem.readUsize(objectAddress, 3 * word) || !__ntsc_expando_is_own(shape)) {
    mem.writeUsize(__ntsc_expando_value_address(objectAddress, shape, found), 0, __NTSC_EXPANDO_UNDEFINED_WORD);
    return 0;
  }
  // Move the external values after the key down one place, then a
  // descriptor without it.
  index = found;
  while (index + 1 < count) {
    const next = mem.readUsize(__ntsc_expando_value_address(objectAddress, shape, index + 1), 0);
    mem.writeUsize(__ntsc_expando_value_address(objectAddress, shape, index), 0, next);
    index += 1;
  }
  mem.writeUsize(__ntsc_expando_value_address(objectAddress, shape, count - 1), 0, __NTSC_EXPANDO_UNDEFINED_WORD);
  const nextCount = count - 1;
  const capacity = __ntsc_expando_capacity(nextCount);
  const entriesBytes = capacity * 2 * word;
  const descriptor = __ntsc_expando_new_descriptor(capacity, shape);
  mem.writeUsize(descriptor, 0, nextCount);
  if (found > 0) mem.copy(descriptor + word, shape + word, found * 2 * word);
  if (found < nextCount) mem.copy(descriptor + word + found * 2 * word, shape + word + (found + 1) * 2 * word, (nextCount - found) * 2 * word);
  const presenceSlot = word + nextCount * 2 * word;
  if (presence === 0) {
    mem.writeUsize(descriptor, presenceSlot, 0);
  } else {
    const table = descriptor + word + entriesBytes + word;
    if (found > 0) mem.copy(table, presence, found * 2 * word);
    if (found < nextCount) mem.copy(table + found * 2 * word, presence + (found + 1) * 2 * word, (nextCount - found) * 2 * word);
    mem.writeUsize(descriptor, presenceSlot, table);
  }
  mem.writeUsize(objectAddress, 2 * word, descriptor);
  return 1;
}

/**
 * `delete target[key]` / `delete target.key`: true, as in JavaScript (a key
 * that is not there is deleted too). An array's element becomes a hole read as
 * undefined.
 */
export function __ntsc_object_delete(target: unknown, key: unknown): boolean {
  if (target === null || target === undefined) throw new TypeError("Cannot convert undefined or null to object");
  if (typeof target !== "object" && typeof target !== "function") return true;
  const name = "" + key;
  const objectAddress = __ntsc_mem_value_address_native(target);
  // Objects (heap kind 1) have descriptors; arrays and the rest keep the old write.
  if (__ntsc_array_is_array(target) || mem.readUsize(objectAddress, 0) !== 1) {
    __ntsc_json_plain_set_property_api(target, name, undefined);
    return true;
  }
  const nameAddress = __ntsc_mem_value_address_native(name);
  __ntsc_object_delete_key(objectAddress, mem.readUsize(nameAddress, 40), __ntsc_string_byte_length_native(name));
  return true;
}

