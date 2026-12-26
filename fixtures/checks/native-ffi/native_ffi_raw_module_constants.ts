import { console } from "native:console";
import { foreign, type i32, type usize } from "native:ffi";
import { STEP } from "./native_ffi_raw_module_constants_plain.ts";
import { AFTER, NEXT, SIZE, TAKER, UP, plusStep, plusTaker } from "./native_ffi_raw_module_constants_raw.ts";
const outer = foreign.lib("c").fn<(v: i32) => i32>("abs");
const wide = foreign.indirect<(v: usize) => usize>();
const back = foreign.indirect<(v: i32) => i32>();
function show(what: string, n: number): void { console.log(what, n); }
show("taker", TAKER); show("size", SIZE); show("next", NEXT); show("up", UP);
console.log(outer(TAKER), back(foreign.addressOf(plusTaker), 3));
const words: number[] = [TAKER, SIZE];
console.log(words.join(","), `${NEXT}`, TAKER === -21);
// The other way around: constants of this lane read in the raw module.
console.log("step", wide(foreign.addressOf(plusStep), 1000), STEP, AFTER);
