// A `ptr` that C gives is the number that its type says: sums, comparisons, text, keys, and zero for a null pointer.
import { console } from "native:console";
import { foreign, type i32, type ptr, type usize, type utf8 } from "native:ffi";
import { Map } from "native:map";
import { mem } from "native:mem";
import "native:string";

const libc = foreign.lib("c");
const malloc = libc.fn<(bytes: usize) => ptr>("malloc");
const free = libc.fn<(at: ptr) => void>("free");
const memchr = libc.fn<(at: ptr, byte: i32, bytes: usize) => ptr>("memchr");
const word = libc.fn<(text: utf8, end: ptr, base: i32) => ptr>("strtoull");

const at = malloc(32);
const place = mem.addr(at);
mem.fill(at, 0, 32);
mem.writeU8(at, 5, 77);

function moved(from: ptr, by: number): number {
  return from + by;
}
let running = at;
running += 8;
console.log("sum", at + 4 === place + 4, moved(at, 3) - place, running - at, at - place, -at === -place, at % 16 === place % 16);
console.log("order", at > 0, at < 5, at >= place, Math.max(at, 1) === place, (at | 0) === (place | 0));

const found = memchr(at, 77, 32), none = memchr(at, 78, 32);
console.log("found", found - at, found === at + 5, found !== at, mem.readU8(at + 5, 0), mem.readU8(found, 0));
console.log("null", none === 0, none !== 0, none ? "set" : "empty", !none, none + 1, String(none), `${none}`);
console.log("text", typeof at, typeof none, String(at) === String(place), `${at}` === `${place}`);

const names = new Map<number, string>();
names.set(at, "first");
console.log("key", names.get(place) ?? "absent", names.get(memchr(at, 0, 32)) ?? "absent", [at, none].indexOf(place), [at].includes(place));

mem.writePtr(at, 8, found);
mem.writePtr(at, 16, none);
console.log("memory", mem.readPtr(at, 8) - at, mem.readPtr(at, 16) === 0, mem.readPtr(at, 8) === found);

// A word that no number holds goes whole between C and the memory.
for (const text of ["b400007a12345678", "4000000000000001", "ffffffffffffffff", "0fffffffffffffff", "1000000000000000"]) {
  const wide = word(text, 0, 16);
  mem.writePtr(at, 0, wide);
  mem.writePtr(at, 24, mem.readPtr(at, 0));
  console.log(text, mem.readU32(at, 28), mem.readU32(at, 24), wide === word(text, 0, 16), wide === 0);
}
free(at);
