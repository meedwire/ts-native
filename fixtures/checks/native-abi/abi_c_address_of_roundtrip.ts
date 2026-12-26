import { console } from "native:console";
import { foreign, type usize } from "native:ffi";
import { abi } from "native:ffi";

function alpha(x: usize): usize {
  return x;
}
abi.c(alpha);

function beta(x: usize): usize {
  return x;
}
abi.c(beta);

// addressOf and symbolAddress of a compiled-in symbol agree and are non-zero;
// distinct functions have distinct addresses.
const a1 = foreign.addressOf(alpha);
const a2 = foreign.symbolAddress("alpha");
const b1 = foreign.addressOf(beta);
let ok = 1;
if (a1 === 0) ok = 0;
if (a1 !== a2) ok = 0;
if (a1 === b1) ok = 0;
console.log("ABI_C_ADDRESSOF_ROUNDTRIP_DONE ok=" + ok);
