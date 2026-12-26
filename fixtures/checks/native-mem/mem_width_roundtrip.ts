import { console } from "native:console";
import { foreign, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";

const libc = foreign.lib("c");
const malloc = libc.fn<(size: usize) => ptr<"void">>("malloc");
const free = libc.fn<(value: ptr<"void">) => void>("free");

const p = malloc(64);

mem.writeU8(p, 0, 200);
console.log(mem.readU8(p, 0));

mem.writeU16(p, 8, 40000);
console.log(mem.readU16(p, 8));

mem.writeU32(p, 16, 3000000000);
console.log(mem.readU32(p, 16));

mem.writeUsize(p, 24, 1234567890123);
console.log(mem.readUsize(p, 24));

mem.writeI32(p, 32, -12345);
console.log(mem.readI32(p, 32));

mem.writeF64(p, 40, 3.5);
console.log(mem.readF64(p, 40));

free(p);
console.log("MEM_WIDTH_ROUNDTRIP_DONE");
