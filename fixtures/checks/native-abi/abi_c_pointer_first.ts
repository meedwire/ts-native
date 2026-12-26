// A C entry whose first parameter is a pointer does arithmetic with it, as one in any other place.
import "native:string";
import { console } from "native:console";
import { mem } from "native:mem";
import { abi, foreign, type usize, type i32, type ptr } from "native:ffi";
function first(p: ptr, n: i32): i32 { return mem.readI32(p + 4, 0) + n; }
abi.c(first);
function second(n: i32, p: ptr): i32 { return mem.readI32(p + 4, 0) + n; }
abi.c(second);
const libc = foreign.lib("c");
const malloc = libc.fn<(n: usize) => ptr>("malloc");
const block = malloc(16);
mem.writeI32(block, 0, 7); mem.writeI32(block, 4, 41);
const callFirst = foreign.indirect<(p: ptr, n: i32) => i32>();
const callSecond = foreign.indirect<(n: i32, p: ptr) => i32>();
console.log("second " + callSecond(foreign.addressOf(second), 1, block));
console.log("first " + callFirst(foreign.addressOf(first), block, 1));
console.log("ABI_C_POINTER_FIRST_PASS");
