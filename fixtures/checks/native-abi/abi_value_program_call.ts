import { console } from "native:console";
import { abi, foreign, type usize } from "native:ffi";
import "./abi_value_program_call_raw.ts";

// The public name of a function with `@abi("value")` is an entry with no
// environment before its arguments: a call of the program went to it, and every
// argument arrived one place later (`join(7, 3)` was 1007).

@abi("value")
function prova_plain(left: number, right: number): number { return left * 100 + right; }

const lib = foreign.lib("c");
const join = lib.fn<(object: usize, key: usize) => usize>("prova_c_join");
const sum = lib.fn<(from: usize, to: usize) => usize>("prova_c_sum");
const held: (left: number, right: number) => number = prova_plain;

console.log(`join=${join(7, 3)} sum=${sum(0, 5)}`);
console.log(`plain=${prova_plain(7, 3)} held=${held(8, 4)}`);
