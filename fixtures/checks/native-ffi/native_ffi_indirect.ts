import { console } from "native:console";
import { abi, foreign, type ptr, type utf8, type i32, type f64 } from "native:ffi";

const invokeLength = foreign.indirect<(text: utf8) => i32>();
const invokeCompare = foreign.indirect<(left: utf8, right: utf8) => i32>();
const invokeAbsolute = foreign.indirect<(value: f64) => f64>();
const loader = foreign.lib("dl");
const openImage = loader.fn<(path: ptr, flags: i32) => ptr>("dlopen");
const findSymbol = loader.fn<(handle: ptr, name: utf8) => ptr>("dlsym");
const closeImage = loader.fn<(handle: ptr) => i32>("dlclose");
const invokeMixed = foreign.indirect<(a: i32, b: i32, c: i32, d: i32, e: i32, f: i32, g: i32, h: i32, i: i32, x: f64, y: f64) => f64>();

function indirectMixedTarget(a: i32, b: i32, c: i32, d: i32, e: i32, f: i32, g: i32, h: i32, i: i32, x: f64, y: f64): f64 {
  return a + b + c + d + e + f + g + h + i + x + y;
}
abi.c(indirectMixedTarget);

function verifyIndirectPointers() {
  const handle = openImage(0, 1);
  const lengthAddress = findSymbol(handle, "strlen");
  const compareAddress = findSymbol(handle, "strcmp");
  const absoluteAddress = findSymbol(handle, "fabs");
  if (invokeLength(lengthAddress, "pointer-call") !== 12) throw new Error("indirect utf8 argument mismatch");
  if (invokeCompare(compareAddress, "a", "b") >= 0) throw new Error("indirect signed return mismatch");
  if (invokeAbsolute(absoluteAddress, -12.5) !== 12.5) throw new Error("indirect float mismatch");
  if (invokeMixed(foreign.addressOf(indirectMixedTarget), 1, 2, 3, 4, 5, 6, 7, 8, 9, 0.25, 0.5) !== 45.75) throw new Error("indirect stack arguments mismatch");
  closeImage(handle);
}

verifyIndirectPointers();
console.log("NATIVE_FFI_INDIRECT_PASS");
