/**
 * mem.bytes(view) is the address of the first byte of a typed array, a view or a buffer: blocks go in and out of it whole.
 */
import "native:string";
import { console } from "native:console";
import { foreign, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";

const libc = foreign.lib("c");
const malloc = libc.fn<(size: usize) => ptr<"void">>("malloc");
const free = libc.fn<(value: ptr<"void">) => void>("free");

const all = new Uint8Array(1000);
for (let i = 0; i < all.length; i++) all[i] = i % 251;
const room = malloc(all.length);
mem.copy(room, mem.bytes(all), all.length);
let wrong = 0;
for (let i = 0; i < all.length; i++) if (mem.readU8(room, i) !== i % 251) wrong++;

// A view starts where it starts, and the buffer at its first byte.
const part = all.subarray(10, 20);
if (mem.readU8(mem.bytes(part), 0) !== 10) wrong++;
if (mem.readU8(mem.bytes(all.buffer), 3) !== 3) wrong++;
const words = new Uint32Array([1, 0xffffffff]);
if (mem.readU32(mem.bytes(words), 4) !== 0xffffffff) wrong++;
if (mem.readU8(mem.bytes(new DataView(all.buffer, 7)), 0) !== 7) wrong++;

// And in.
mem.fill(room, 9, 10);
mem.copy(mem.bytes(part), room, part.length);
if (all[9] !== 9 || all[10] !== 9 || all[19] !== 9 || all[20] !== 20) wrong++;
free(room);
if (wrong !== 0) throw new Error("MEM_BYTES " + wrong);
console.log("MEM_BYTES_PASS");
