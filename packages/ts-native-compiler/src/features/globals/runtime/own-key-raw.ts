/** The search of `hasOwnProperty` in the descriptor of a plain object, on machine words. */
import { abi, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";

"use raw";

/**
 * 1 when the descriptor of the object has the key, where an optional field that is absent is too; 2 when it has not. 0 is no answer: an object of a class or of
 * the library, which has a key of the runtime (`__…`), and what is no plain object. The descriptor that an object gains with its first added key lists all of them
 * in the same way (objects/runtime/expando.ts). The key of a descriptor ends in a zero; the text of the program may be a slice, so its size comes along.
 */
function ntsc_own_key(object: ptr, text: ptr, bytes: i32): i32 {
  if (mem.wordBytes() !== 8 || mem.readUsize(object, 0) !== 1) return 0;
  const shape = mem.readUsize(object, 16);
  if (shape === 0) return 0;
  const count = mem.readUsize(shape, 0);
  let found: i32 = 2, index = 0;
  while (index < count) {
    const key = mem.readUsize(shape, 8 + index * 16);
    if (mem.readU8(key, 0) === 95 && mem.readU8(key, 1) === 95) return 0;
    if (found === 2) {
      let at = 0;
      while (at < bytes && mem.readU8(key, at) === mem.readU8(text, at)) at = at + 1;
      if (at === bytes && mem.readU8(key, at) === 0) found = 1;
    }
    index = index + 1;
  }
  return found;
}
abi.c(ntsc_own_key);
