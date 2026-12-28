import { abi, foreign, type i32, type isize, type usize } from "native:ffi";

"use raw";

// C writes 32 bits and leaves the other half of the register as it likes: the type says that the value is negative.
const swapped = foreign.lib("c").fn<(v: usize) => i32>("htonl");
export function below(v: usize): i32 { return swapped(v) < 0 ? 1 : 0; }
abi.c(below);
export function same(v: usize): i32 { return swapped(v) === -2 ? 1 : 0; }
abi.c(same);
export function whole(v: usize): isize { const answer: isize = swapped(v); return answer + 10; }
abi.c(whole);
