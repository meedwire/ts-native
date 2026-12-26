// The declarations of `foreign` in a module that waits: they are for the compiler, and not values the module computes (KNOWN_ISSUES 471).
import { console } from "native:console";
import { foreign, type i32 } from "native:ffi";

const libc = foreign.lib("c");
const abs = libc.fn<(n: i32) => i32>("abs");
const later = await Promise.resolve(-4 as i32);
const direct = foreign.lib("c").fn<(n: i32) => i32>("abs");
function both(n: i32): number { return abs(n) + direct(n); }
console.log(abs(-3 as i32), abs(later), both(later));
console.log("NATIVE_FFI_TOP_LEVEL_AWAIT_DONE");
