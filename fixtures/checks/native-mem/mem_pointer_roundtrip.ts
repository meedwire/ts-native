// A pointer in memory, whole: an object of the system may use every bit of it, which no number holds.
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { mem } from "native:mem";

const libc = foreign.lib("c");
const malloc = libc.fn<(bytes: usize) => ptr>("malloc");
const free = libc.fn<(p: ptr) => void>("free");

const cell = malloc(16);
const target = malloc(8);
mem.writeU32(target, 0, 0x11223344);

// The address of an allocation.
mem.writePtr(cell, 0, target);
const back = mem.readPtr(cell, 0);
if (mem.readUsize(cell, 0) !== mem.addr(target) || mem.readU32(back, 0) !== 0x11223344) throw new Error("address");

// All 64 bits, as in a small NSString on ARM64.
if (mem.wordBytes() === 8) {
  mem.writeU32(cell, 0, 0x89abcdef);
  mem.writeU32(cell, 4, 0xa1234567);
  mem.writePtr(cell, 8, mem.readPtr(cell, 0));
  if (mem.readU32(cell, 8) !== 0x89abcdef || mem.readU32(cell, 12) !== 0xa1234567) throw new Error("whole word");
}

// No pointer, and one that is a number.
mem.writePtr(cell, 0, 0);
if (mem.addr(mem.readPtr(cell, 0)) !== 0 || mem.readUsize(cell, 0) !== 0) throw new Error("null");
let offset = 0;
for (let i = 0; i < 2; i += 1) { mem.writePtr(cell, offset, target); offset += mem.wordBytes(); }
if (mem.readU32(mem.readPtr(cell, offset - mem.wordBytes()), 0) !== 0x11223344) throw new Error("offset");
free(target);
free(cell);
console.log("MEM_POINTER_ROUNDTRIP_DONE");
