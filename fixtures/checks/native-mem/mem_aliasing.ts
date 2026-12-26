import { console } from "native:console";
import { foreign, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";

const libc = foreign.lib("c");
const malloc = libc.fn<(size: usize) => ptr<"void">>("malloc");
const free = libc.fn<(value: ptr<"void">) => void>("free");

const p = malloc(16);

// Write a 32-bit word, then read back its bytes (little-endian) and reconstruct.
mem.writeU32(p, 0, 0x11223344);
const b0 = mem.readU8(p, 0);
const b1 = mem.readU8(p, 1);
const b2 = mem.readU8(p, 2);
const b3 = mem.readU8(p, 3);
console.log(b0);
console.log(b1);
console.log(b2);
console.log(b3);
const recon = b0 + b1 * 256 + b2 * 65536 + b3 * 16777216;
console.log(recon);

// Sub-width store must not clobber neighbours.
mem.writeU32(p, 4, 0);
mem.writeU8(p, 4, 0xAB);
console.log(mem.readU32(p, 4));

free(p);
console.log("MEM_ALIASING_DONE");
