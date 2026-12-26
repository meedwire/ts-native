/**
 * mem.wordBytes() is the target's pointer width, constant-folded by the emitter.
 * It is NOT the width of a usize access: `writeUsize` fills an 8-byte slot on
 * every target (on ARMv7 the value's word plus a zeroed high word, the layout the
 * self-hosted runtime shares across targets), so a 32-bit C field is written with
 * `writeU32` where `wordBytes()` is 4.
 */
import "native:string";
import { console } from "native:console";
import { foreign, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";

const libc = foreign.lib("c");
const malloc = libc.fn<(size: usize) => ptr<"void">>("malloc");
const free = libc.fn<(value: ptr<"void">) => void>("free");

const width = mem.wordBytes();
if (width !== 4 && width !== 8) throw new Error("MEM_WORD_BYTES_RANGE");

const p = malloc(16);
for (let i = 0; i < 16; i++) mem.writeU8(p, i, 0xff);
mem.writeUsize(p, 0, 1);
if (mem.readUsize(p, 0) !== 1) throw new Error("MEM_WORD_BYTES_USIZE_ROUNDTRIP");
let covered = 0;
for (let i = 0; i < 16; i++) {
  if (mem.readU8(p, i) !== 0xff) covered = i + 1;
}
free(p);
if (covered !== 8) throw new Error("MEM_WORD_BYTES_USIZE_SLOT " + covered);
console.log("MEM_WORD_BYTES_PASS width=" + width);
