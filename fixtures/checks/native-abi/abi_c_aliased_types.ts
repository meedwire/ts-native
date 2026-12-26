// C entries whose parameters and returns are named by an alias: the ABI kind is the one of the type behind it.
import "native:string";
import { console } from "native:console";
import { abi, foreign, type usize, type i32, type ptr } from "native:ffi";
function plus(value: usize): usize { return value + 1; }
abi.c(plus);
function plain(value: usize): usize { return value + 1; }
const call = foreign.indirect<(value: usize) => usize>();
const at = foreign.addressOf(plus);
console.log("plus " + call(at, 5) + " plain " + plain(5));
type Count = i32; type Big = usize; type Env = ptr<"Env">;
function count(value: Count, big: Big): Count { return value * 2 + big; }
abi.c(count);
const callCount = foreign.indirect<(value: i32, big: usize) => i32>();
console.log("count " + callCount(foreign.addressOf(count), -4, 3));
function keep(env: Env): Env { return env; }
abi.c(keep);
const callKeep = foreign.indirect<(env: usize) => usize>();
console.log("keep " + callKeep(foreign.addressOf(keep), 4096));
console.log("ABI_C_ALIASED_TYPES_PASS");
