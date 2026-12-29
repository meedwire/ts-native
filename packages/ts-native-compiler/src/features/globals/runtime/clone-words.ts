/**
 * What clone.ts does with machine words, over the messages of the threads (features/threads/runtime/message.ts): the message is made as for a thread, and
 * read here, because a copy in the same heap refuses the functions that a thread takes and may need all of its objects. A program enters by the C ABI.
 */
import { abi } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import {
  HEAP_SIZE, HEAP_SLOTS, KIND_FUNCTION, MESSAGE_COUNT, MESSAGE_HAS_FUNCTION, MESSAGE_HEAD, MESSAGE_ROOT, messageFreeBlock, messagePack, messageRaw,
  recordBytes, unpackFill, unpackNew, unpackWord,
} from "../../threads/runtime/message.ts";

"use raw";

/** The first element of `array` as a message; below 8, why it cannot go. */
function ntsc_clone_pack(array: ptr): ptr {
  const message = messagePack(array);
  if (message < 8) return message;
  // A program with threads has functions that may go to them, and not in a copy.
  const count = mem.readUsize(message, MESSAGE_COUNT);
  let record = message + MESSAGE_HEAD, at = 0;
  while (at < count) {
    if (mem.readUsize(record, 0) === KIND_FUNCTION) {
      messageFreeBlock(message);
      return MESSAGE_HAS_FUNCTION;
    }
    record = record + recordBytes(record);
    at = at + 1;
  }
  return message;
}
abi.c(ntsc_clone_pack);

/** Makes the value, as the first element of `array`, and frees the message. `all` other than 0: `array` gets every object, the value first. */
function ntsc_clone_unpack(message: ptr, array: ptr, all: usize): void {
  const count = mem.readUsize(message, MESSAGE_COUNT);
  // The collector reads such a block word by word, so what is in it stays alive.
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
  const root = unpackWord(objects, mem.readUsize(message, MESSAGE_ROOT));
  if (all !== 0) {
    mem.writeUsize(array, HEAP_SLOTS, count);
    mem.writeUsize(array, HEAP_SLOTS + 8, objects);
    mem.writeUsize(array, HEAP_SIZE, count);
  }
  mem.writeUsize(mem.readUsize(array, HEAP_SLOTS + 8), 0, root);
  messageFreeBlock(message);
}
abi.c(ntsc_clone_unpack);
