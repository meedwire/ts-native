import { console } from "native:console";
import { foreign, type i32, type isize, type ptr } from "native:ffi";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import {
  descendingInferred, descendingAnnotated, signedLess, signedIsizeLess,
  pointerLess, legacyLess, mixedLess, pointerHighOrder,
} from "./abi_raw_signed_comparison_kernel";

const scan = foreign.indirect<(input: ptr, length: i32) => i32>();
const compare = foreign.indirect<(left: i32, right: i32) => i32>();
const compareIsize = foreign.indirect<(left: isize, right: isize) => i32>();
const invokeNoArgs = foreign.indirect<() => i32>();
const input = new Bytes(4, "erase");
try {
  input.push(1); input.push(2); input.push(3); input.push(4);
  if (scan(foreign.addressOf(descendingInferred), input.data, input.length) !== 1 ||
      scan(foreign.addressOf(descendingAnnotated), input.data, input.length) !== 1 ||
      compare(foreign.addressOf(signedLess), -1, 0) !== 1 ||
      compareIsize(foreign.addressOf(signedIsizeLess), -1, 0) !== 1 ||
      invokeNoArgs(foreign.addressOf(pointerHighOrder)) !== 1) {
    throw new Error("ABI_RAW_SIGNED_COMPARISON");
  }
  // Retain symbols for the ARMv7 signed/unsigned instruction gate.
  foreign.addressOf(pointerLess);
  foreign.addressOf(legacyLess);
  foreign.addressOf(mixedLess);
  console.log("ABI_RAW_SIGNED_COMPARISON_PASS");
} finally { input.close(); }
