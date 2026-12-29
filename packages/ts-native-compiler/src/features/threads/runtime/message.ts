/**
 * A value of the program as bytes that belong to no heap: how it goes from one
 * thread to another. Shared references and cycles stay as they are; numbers,
 * strings, plain objects, arrays, dictionaries and errors go, and a function
 * goes only when the compiler copied it for the threads. `structuredClone` copies with the same steps (globals/runtime/clone-words.ts).
 *
 * A message is a block of the system's malloc: MESSAGE_NEXT to MESSAGE_ROOT,
 * then one record for each object of the graph, in the order they were found.
 * A value in a record is the word itself when it is no pointer, or the number
 * of its object, tagged MESSAGE_REF.
 */
import { foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { mem } from "native:mem";

"use raw";

const messageC = foreign.lib("c");
const messageMalloc = messageC.fn<(size: usize) => ptr>("malloc");
const messageCalloc = messageC.fn<(count: usize, size: usize) => ptr>("calloc");
const messageRealloc = messageC.fn<(address: ptr, size: usize) => ptr>("realloc");
export const messageFreeBlock = messageC.fn<(address: ptr) => void>("free");
const messageImage = messageC.fn<() => ptr>("ntsc_threads_image");
const messageHeap = messageC.fn<(bytes: usize) => ptr>("ntsc_threads_heap");
export const messageRaw = messageC.fn<(bytes: usize) => ptr>("ntsc_threads_raw");
const messageAddKey = messageC.fn<(object: ptr, key: ptr) => void>("ntsc_threads_add_key");

export const MESSAGE_NEXT = 0;
export const MESSAGE_ID = 8;
export const MESSAGE_STATUS = 16;
export const MESSAGE_COUNT = 24;
export const MESSAGE_ROOT = 32;
export const MESSAGE_HEAD = 40;

const MESSAGE_REF = 5;

// Heap kinds (runtime/core-types.ts) and the header every object has.
const KIND_OBJECT = 1;
const KIND_ARRAY = 2;
export const KIND_FUNCTION = 3;
/** FunctionHeapFlags.ClassMethod: it has a home beside its environment, which stays in this thread. */
const FUNCTION_CLASS_METHOD = 1;
const KIND_ERROR = 4;
const KIND_STRING = 5;
/** STRING_FLAG_HAS_SURROGATE of string-core.ts; the static flag stays behind, the copy is not static. */
const STRING_HAS_SURROGATE = 2;
const KIND_NUMBER = 6;
/** An object with a descriptor of its own (objects/runtime/expando.ts); only in a message. */
const KIND_DICTIONARY = 64;
const KIND_ERROR_DICTIONARY = 65;
const HEAP_FLAGS = 8;
const HEAP_SHAPE = 16;
export const HEAP_SIZE = 24;
export const HEAP_SLOTS = 32;
const HEAP_HEAD = 32;

const VALUE_UNDEFINED = 2;
const EXPANDO_MAGIC = 87395438548312;

// Why a value cannot go; index.ts says it in words.
export const MESSAGE_NO_MEMORY = 1;
export const MESSAGE_HAS_FUNCTION = 2;
const MESSAGE_HAS_OTHER = 3;

/** The writer's state, one block of malloc: a pack is never interrupted by another in the same thread. */
const PACK_OUT = 0;
const PACK_AT = 8;
const PACK_ROOM = 16;
const PACK_COUNT = 24;
const PACK_OBJECTS = 32;
const PACK_OBJECTS_ROOM = 40;
const PACK_TABLE = 48;
const PACK_TABLE_MASK = 56;
const PACK_FAILURE = 64;
const PACK_BYTES = 72;

function packFail(pack: ptr, reason: usize): void {
  if (mem.readUsize(pack, PACK_FAILURE) === 0) mem.writeUsize(pack, PACK_FAILURE, reason);
}

/** Room for `bytes` more in the message; returns where they start, 0 when there is no memory. */
function packRoom(pack: ptr, bytes: usize): ptr {
  const at = mem.readUsize(pack, PACK_AT);
  if (at + bytes > mem.readUsize(pack, PACK_ROOM)) {
    const room = (at + bytes) * 2;
    const grown = messageRealloc(mem.readUsize(pack, PACK_OUT), room);
    if (grown === 0) {
      packFail(pack, MESSAGE_NO_MEMORY);
      return 0;
    }
    mem.writeUsize(pack, PACK_OUT, grown);
    mem.writeUsize(pack, PACK_ROOM, room);
  }
  mem.writeUsize(pack, PACK_AT, at + bytes);
  return mem.readUsize(pack, PACK_OUT) + at;
}

function packSlotOf(table: ptr, mask: usize, object: ptr): ptr {
  let slot = ((object >>> 4) * 40503) & mask;
  while (true) {
    const found = mem.readUsize(table, slot * 16);
    if (found === 0 || found === object) return table + slot * 16;
    slot = (slot + 1) & mask;
  }
}

function packGrowTable(pack: ptr): number {
  const mask = mem.readUsize(pack, PACK_TABLE_MASK);
  const wide = mask * 2 + 1;
  const table = messageCalloc(wide + 1, 16);
  if (table === 0) return 0;
  const old = mem.readUsize(pack, PACK_TABLE);
  let at = 0;
  while (at <= mask) {
    const object = mem.readUsize(old, at * 16);
    if (object !== 0) {
      const slot = packSlotOf(table, wide, object);
      mem.writeUsize(slot, 0, object);
      mem.writeUsize(slot, 8, mem.readUsize(old, at * 16 + 8));
    }
    at = at + 1;
  }
  messageFreeBlock(old);
  mem.writeUsize(pack, PACK_TABLE, table);
  mem.writeUsize(pack, PACK_TABLE_MASK, wide);
  return 1;
}

/** The word that says `value` in a message; an object not seen yet takes the next number. */
function packValue(pack: ptr, value: usize): usize {
  if ((value & 7) !== 0) return value;
  if (value === 0) return VALUE_UNDEFINED;
  const slot = packSlotOf(mem.readUsize(pack, PACK_TABLE), mem.readUsize(pack, PACK_TABLE_MASK), value);
  if (mem.readUsize(slot, 0) === value) return (mem.readUsize(slot, 8) << 3) | MESSAGE_REF;
  const count = mem.readUsize(pack, PACK_COUNT);
  mem.writeUsize(slot, 0, value);
  mem.writeUsize(slot, 8, count);
  const room = mem.readUsize(pack, PACK_OBJECTS_ROOM);
  if (count === room) {
    const grown = messageRealloc(mem.readUsize(pack, PACK_OBJECTS), room * 16);
    if (grown === 0) {
      packFail(pack, MESSAGE_NO_MEMORY);
      return VALUE_UNDEFINED;
    }
    mem.writeUsize(pack, PACK_OBJECTS, grown);
    mem.writeUsize(pack, PACK_OBJECTS_ROOM, room * 2);
  }
  mem.writeUsize(mem.readUsize(pack, PACK_OBJECTS), count * 8, value);
  mem.writeUsize(pack, PACK_COUNT, count + 1);
  if ((count + 1) * 2 > mem.readUsize(pack, PACK_TABLE_MASK)) {
    if (packGrowTable(pack) === 0) packFail(pack, MESSAGE_NO_MEMORY);
  }
  return (count << 3) | MESSAGE_REF;
}

/** Writes `count` values that start at `from`. The room is taken first: finding an object never moves the message. */
function packValues(pack: ptr, to: ptr, from: ptr, count: usize): void {
  let at = 0;
  while (at < count) {
    const value = mem.readUsize(from, at * 8);
    mem.writeUsize(to, at * 8, (value & 7) !== 0 ? value : packValue(pack, value));
    at = at + 1;
  }
}

/** The copy that a thread runs of the function at `code`; 0 when it has none. */
function packCodeOf(code: usize): usize {
  const image = messageImage();
  const count = mem.readUsize(image, 40);
  let at = 0;
  while (at < count) {
    if (mem.readUsize(image, 48 + at * 16) === code) return mem.readUsize(image, 56 + at * 16);
    at = at + 1;
  }
  return 0;
}

/** kind, bytes, flags, length in units; then the bytes. */
function packString(pack: ptr, object: ptr): void {
  const length = mem.readUsize(object, HEAP_SIZE);
  const padded = (length + 8) & -8;
  const to = packRoom(pack, 32 + padded);
  if (to === 0) return;
  mem.writeUsize(to, 0, KIND_STRING);
  mem.writeUsize(to, 8, length);
  mem.writeUsize(to, 16, mem.readUsize(object, HEAP_FLAGS) & STRING_HAS_SURROGATE);
  mem.writeUsize(to, 24, mem.readUsize(object, HEAP_SLOTS));
  mem.writeUsize(to, 32 + padded - 8, 0);
  if (length !== 0) mem.copy(to + 32, mem.readUsize(object, HEAP_SLOTS + 8), length);
}

function packArray(pack: ptr, object: ptr): void {
  const length = mem.readUsize(object, HEAP_SIZE);
  const to = packRoom(pack, 16 + length * 8);
  if (to === 0) return;
  mem.writeUsize(to, 0, KIND_ARRAY);
  mem.writeUsize(to, 8, length);
  if (length !== 0) packValues(pack, to + 16, mem.readUsize(object, HEAP_SLOTS + 8), length);
}

/** kind, flags, shape, slots; then the presence words and the slots. */
function packShaped(pack: ptr, object: ptr, kind: usize): void {
  const flags = mem.readUsize(object, HEAP_FLAGS);
  const slots = mem.readUsize(object, HEAP_SIZE);
  const to = packRoom(pack, 32 + (flags + slots) * 8);
  if (to === 0) return;
  mem.writeUsize(to, 0, kind);
  mem.writeUsize(to, 8, flags);
  mem.writeUsize(to, 16, mem.readUsize(object, HEAP_SHAPE));
  mem.writeUsize(to, 24, slots);
  if (flags !== 0) mem.copy(to + 32, object + HEAP_SLOTS, flags * 8);
  packValues(pack, to + 32 + flags * 8, object + HEAP_SLOTS + flags * 8, slots);
}

/** The object gained a key: its descriptor is of its own heap and dies with it, so the keys go by name. */
function ownsDescriptor(object: ptr): boolean {
  const shape = mem.readUsize(object, HEAP_SHAPE);
  return shape !== 0 && mem.readUsize(shape - 16, 0) === EXPANDO_MAGIC;
}

/** kind, flags, inline slots, keys; then the presence words and each key with its value. */
function packDictionary(pack: ptr, object: ptr, kind: usize): void {
  const flags = mem.readUsize(object, HEAP_FLAGS);
  const inline = mem.readUsize(object, HEAP_SIZE);
  const descriptor = mem.readUsize(object, HEAP_SHAPE);
  const keys = mem.readUsize(descriptor, 0);
  const to = packRoom(pack, 32 + flags * 8 + keys * 16);
  if (to === 0) return;
  mem.writeUsize(to, 0, kind);
  mem.writeUsize(to, 8, flags);
  mem.writeUsize(to, 16, inline);
  mem.writeUsize(to, 24, keys);
  if (flags !== 0) mem.copy(to + 32, object + HEAP_SLOTS, flags * 8);
  const pairs = to + 32 + flags * 8;
  const slots = object + HEAP_SLOTS + flags * 8;
  const outside = mem.readUsize(descriptor - 8, 0);
  let at = 0;
  while (at < keys) {
    mem.writeUsize(pairs, at * 16, packValue(pack, mem.readUsize(descriptor, 16 + at * 16)));
    const value = at < inline ? mem.readUsize(slots, at * 8) : mem.readUsize(outside, (at - inline) * 8);
    mem.writeUsize(pairs, at * 16 + 8, packValue(pack, value));
    at = at + 1;
  }
}

/** kind, code, flags, environment. One with properties written on it (it has a shape) is refused, not sent without them. */
function packFunction(pack: ptr, object: ptr): void {
  const code = packCodeOf(mem.readUsize(object, HEAP_SLOTS));
  if (code === 0 || mem.readUsize(object, HEAP_SHAPE) !== 0 || (mem.readUsize(object, HEAP_FLAGS) & FUNCTION_CLASS_METHOD) !== 0) {
    packFail(pack, MESSAGE_HAS_FUNCTION);
    return;
  }
  const to = packRoom(pack, 32);
  if (to === 0) return;
  mem.writeUsize(to, 0, KIND_FUNCTION);
  mem.writeUsize(to, 8, code);
  mem.writeUsize(to, 16, mem.readUsize(object, HEAP_FLAGS));
  mem.writeUsize(to, 24, packValue(pack, mem.readUsize(object, HEAP_SLOTS + 8)));
}

function packObject(pack: ptr, object: ptr): void {
  const kind = mem.readUsize(object, 0);
  if (kind === KIND_STRING) {
    packString(pack, object);
  } else if (kind === KIND_ARRAY) {
    packArray(pack, object);
  } else if (kind === KIND_NUMBER) {
    const to = packRoom(pack, 16);
    if (to === 0) return;
    mem.writeUsize(to, 0, KIND_NUMBER);
    mem.writeUsize(to, 8, mem.readUsize(object, HEAP_SLOTS));
  } else if (kind === KIND_OBJECT) {
    if (ownsDescriptor(object)) packDictionary(pack, object, KIND_DICTIONARY);
    else packShaped(pack, object, KIND_OBJECT);
  } else if (kind === KIND_ERROR) {
    if (ownsDescriptor(object)) packDictionary(pack, object, KIND_ERROR_DICTIONARY);
    else packShaped(pack, object, KIND_ERROR);
  } else if (kind === KIND_FUNCTION) {
    packFunction(pack, object);
  } else {
    packFail(pack, MESSAGE_HAS_OTHER);
  }
}

/** The first element of `array` as a message; below 8, why it cannot go. */
export function messagePack(array: ptr): ptr {
  const pack = messageCalloc(1, PACK_BYTES);
  if (pack === 0) return MESSAGE_NO_MEMORY;
  mem.writeUsize(pack, PACK_OUT, messageMalloc(512));
  mem.writeUsize(pack, PACK_ROOM, 512);
  mem.writeUsize(pack, PACK_AT, MESSAGE_HEAD);
  mem.writeUsize(pack, PACK_OBJECTS, messageMalloc(256));
  mem.writeUsize(pack, PACK_OBJECTS_ROOM, 32);
  mem.writeUsize(pack, PACK_TABLE, messageCalloc(64, 16));
  mem.writeUsize(pack, PACK_TABLE_MASK, 63);
  const root = packValue(pack, mem.readUsize(mem.readUsize(array, HEAP_SLOTS + 8), 0));
  let at = 0;
  while (at < mem.readUsize(pack, PACK_COUNT) && mem.readUsize(pack, PACK_FAILURE) === 0) {
    packObject(pack, mem.readUsize(mem.readUsize(pack, PACK_OBJECTS), at * 8));
    at = at + 1;
  }
  const failure = mem.readUsize(pack, PACK_FAILURE);
  let message = mem.readUsize(pack, PACK_OUT);
  if (failure === 0) {
    mem.writeUsize(message, MESSAGE_NEXT, 0);
    mem.writeUsize(message, MESSAGE_COUNT, at);
    mem.writeUsize(message, MESSAGE_ROOT, root);
  } else {
    messageFreeBlock(message);
    message = failure;
  }
  messageFreeBlock(mem.readUsize(pack, PACK_OBJECTS));
  messageFreeBlock(mem.readUsize(pack, PACK_TABLE));
  messageFreeBlock(pack);
  return message;
}

function heapNew(kind: usize, words: usize, size: usize): ptr {
  const object = messageHeap(HEAP_HEAD + words * 8);
  mem.writeUsize(object, 0, kind);
  mem.writeUsize(object, HEAP_FLAGS, 0);
  mem.writeUsize(object, HEAP_SHAPE, 0);
  mem.writeUsize(object, HEAP_SIZE, size);
  return object;
}

function fillUndefined(to: ptr, count: usize): void {
  let at = 0;
  while (at < count) {
    mem.writeUsize(to, at * 8, VALUE_UNDEFINED);
    at = at + 1;
  }
}

function unpackString(record: ptr): ptr {
  const length = mem.readUsize(record, 8);
  const bytes = messageRaw(length + 1);
  if (length !== 0) mem.copy(bytes, record + 32, length);
  mem.writeU8(bytes, length, 0);
  const text = heapNew(KIND_STRING, 2, length);
  mem.writeUsize(text, HEAP_FLAGS, mem.readUsize(record, 16));
  mem.writeUsize(text, HEAP_SLOTS, mem.readUsize(record, 24));
  mem.writeUsize(text, HEAP_SLOTS + 8, bytes);
  return text;
}

/** The object of a record, whole for the collector but with undefined where another object goes. */
export function unpackNew(record: ptr): ptr {
  const kind = mem.readUsize(record, 0);
  if (kind === KIND_STRING) return unpackString(record);
  if (kind === KIND_NUMBER) {
    const number = heapNew(KIND_NUMBER, 1, 8);
    mem.writeUsize(number, HEAP_SLOTS, mem.readUsize(record, 8));
    return number;
  }
  if (kind === KIND_ARRAY) {
    const length = mem.readUsize(record, 8);
    if (length === 0) {
      const empty = heapNew(KIND_ARRAY, 2, 0);
      mem.writeUsize(empty, HEAP_SLOTS, 0);
      mem.writeUsize(empty, HEAP_SLOTS + 8, 0);
      return empty;
    }
    const elements = messageRaw(length * 8);
    fillUndefined(elements, length);
    const array = heapNew(KIND_ARRAY, 2, length);
    mem.writeUsize(array, HEAP_SLOTS, length);
    mem.writeUsize(array, HEAP_SLOTS + 8, elements);
    return array;
  }
  if (kind === KIND_FUNCTION) {
    const task = heapNew(KIND_FUNCTION, 2, 0);
    mem.writeUsize(task, HEAP_FLAGS, mem.readUsize(record, 16));
    mem.writeUsize(task, HEAP_SLOTS, mem.readUsize(record, 8));
    mem.writeUsize(task, HEAP_SLOTS + 8, VALUE_UNDEFINED);
    return task;
  }
  // The dictionary's shape comes with its keys; until then it has only its inline slots.
  const flags = mem.readUsize(record, 8);
  const byName = kind === KIND_DICTIONARY || kind === KIND_ERROR_DICTIONARY;
  const slots = byName ? mem.readUsize(record, 16) : mem.readUsize(record, 24);
  const object = heapNew(kind === KIND_DICTIONARY ? KIND_OBJECT : byName ? KIND_ERROR : kind, flags + slots, slots);
  mem.writeUsize(object, HEAP_FLAGS, flags);
  if (!byName) mem.writeUsize(object, HEAP_SHAPE, mem.readUsize(record, 16));
  if (flags !== 0) mem.copy(object + HEAP_SLOTS, record + 32, flags * 8);
  fillUndefined(object + HEAP_SLOTS + flags * 8, slots);
  return object;
}

export function unpackWord(objects: ptr, word: usize): usize {
  return (word & 7) === MESSAGE_REF ? mem.readUsize(objects, (word >>> 3) * 8) : word;
}

function unpackWords(objects: ptr, from: ptr, to: ptr, count: usize): void {
  let at = 0;
  while (at < count) {
    const word = mem.readUsize(from, at * 8);
    mem.writeUsize(to, at * 8, (word & 7) === MESSAGE_REF ? mem.readUsize(objects, (word >>> 3) * 8) : word);
    at = at + 1;
  }
}

function unpackDictionary(objects: ptr, record: ptr, object: ptr): void {
  const flags = mem.readUsize(record, 8);
  const inline = mem.readUsize(record, 16);
  const keys = mem.readUsize(record, 24);
  const pairs = record + 32 + flags * 8;
  let at = 0;
  while (at < keys) {
    const key = mem.readUsize(objects, (mem.readUsize(pairs, at * 16) >>> 3) * 8);
    messageAddKey(object, mem.readUsize(key, HEAP_SLOTS + 8));
    const value = unpackWord(objects, mem.readUsize(pairs, at * 16 + 8));
    if (at < inline) mem.writeUsize(object, HEAP_SLOTS + (flags + at) * 8, value);
    else mem.writeUsize(mem.readUsize(mem.readUsize(object, HEAP_SHAPE) - 8, 0), (at - inline) * 8, value);
    at = at + 1;
  }
}

/** Gives an object the values of its record; returns the record after it. */
export function unpackFill(objects: ptr, record: ptr, object: ptr): ptr {
  const kind = mem.readUsize(record, 0);
  if (kind === KIND_STRING) return record + 32 + ((mem.readUsize(record, 8) + 8) & -8);
  if (kind === KIND_NUMBER) return record + 16;
  if (kind === KIND_ARRAY) {
    const length = mem.readUsize(record, 8);
    if (length !== 0) unpackWords(objects, record + 16, mem.readUsize(object, HEAP_SLOTS + 8), length);
    return record + 16 + length * 8;
  }
  if (kind === KIND_FUNCTION) {
    mem.writeUsize(object, HEAP_SLOTS + 8, unpackWord(objects, mem.readUsize(record, 24)));
    return record + 32;
  }
  const flags = mem.readUsize(record, 8);
  if (kind === KIND_DICTIONARY || kind === KIND_ERROR_DICTIONARY) {
    unpackDictionary(objects, record, object);
    return record + 32 + flags * 8 + mem.readUsize(record, 24) * 16;
  }
  const slots = mem.readUsize(record, 24);
  unpackWords(objects, record + 32 + flags * 8, object + HEAP_SLOTS + flags * 8, slots);
  return record + 32 + (flags + slots) * 8;
}

export function recordBytes(record: ptr): usize {
  const kind = mem.readUsize(record, 0);
  if (kind === KIND_STRING) return 32 + ((mem.readUsize(record, 8) + 8) & -8);
  if (kind === KIND_NUMBER) return 16;
  if (kind === KIND_ARRAY) return 16 + mem.readUsize(record, 8) * 8;
  if (kind === KIND_FUNCTION) return 32;
  if (kind === KIND_DICTIONARY || kind === KIND_ERROR_DICTIONARY) return 32 + mem.readUsize(record, 8) * 8 + mem.readUsize(record, 24) * 16;
  return 32 + (mem.readUsize(record, 8) + mem.readUsize(record, 24)) * 8;
}

/** Makes the message's value in this thread's heap, as the first element of `array`, and frees the message. */
export function messageUnpack(message: ptr, array: ptr): void {
  const count = mem.readUsize(message, MESSAGE_COUNT);
  let root = mem.readUsize(message, MESSAGE_ROOT);
  if (count !== 0) {
    // In this thread's heap: the collector reads such a block word by word, so what is in it stays alive.
    const objects = messageRaw(count * 8);
    let at = 0;
    while (at < count) {
      mem.writeUsize(objects, at * 8, 0);
      at = at + 1;
    }
    let record = message + MESSAGE_HEAD;
    at = 0;
    while (at < count) {
      mem.writeUsize(objects, at * 8, unpackNew(record));
      record = record + recordBytes(record);
      at = at + 1;
    }
    record = message + MESSAGE_HEAD;
    at = 0;
    while (at < count) {
      record = unpackFill(objects, record, mem.readUsize(objects, at * 8));
      at = at + 1;
    }
    root = unpackWord(objects, root);
  }
  mem.writeUsize(mem.readUsize(array, HEAP_SLOTS + 8), 0, root);
  messageFreeBlock(message);
}
