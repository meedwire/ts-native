import { console } from "native:console";
import { foreign, type i32 } from "native:ffi";
import { compoundArithmeticRaw } from "./abi_raw_compound_arithmetic_kernel";

const invoke = foreign.indirect<(start: i32, step: i32) => i32>();
if (invoke(foreign.addressOf(compoundArithmeticRaw), 5, 3) !== 7) {
  throw new Error("ABI_RAW_COMPOUND_ARITHMETIC");
}
console.log("ABI_RAW_COMPOUND_ARITHMETIC_PASS");
