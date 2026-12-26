// An address has 64 bits: a C function that takes an integer of 32 bits or less would get it without its high bits, and answer wrong.
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";

const c = foreign.lib("c");
const malloc = c.fn<(size: usize) => ptr>("malloc");
const length = c.fn<(text: ptr) => usize>("strlen");
const signed = c.fn<(n: i32) => i32>("abs");
const unsigned = c.fn<(n: u32) => u32>("htonl");
const plain = c.fn<(n: number) => number>("abs");
const wide = c.fn<(n: usize) => usize>("llabs");
const at = malloc(16);

console.log(length(at), wide(at) === at, signed(-3), plain(4));
console.log(signed(at));
console.log(unsigned(malloc(8)));
function show(place: ptr): number { return plain(place); }
show(at);
