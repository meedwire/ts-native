import { foreign, type ptr, type i32, type utf8 } from "native:ffi";
import { mem } from "native:mem";
import { console } from "native:console";
const libcVariadic = foreign.lib("c");
const varAlloc = libcVariadic.fn<(size: i32) => ptr>("malloc");
const varFree = libcVariadic.fn<(data: ptr) => void>("free");
const varFormat = libcVariadic.fn<(data: ptr, size: i32, format: utf8, value: i32, text: utf8) => i32>("snprintf", { variadicFixedArity: 3 });
const data = varAlloc(64);
if (data === 0) throw new Error("allocation failed");
try {
  const count = varFormat(data, 64, "%d:%s", 42, "ts");
  if (count !== 5 || mem.readU8(data, 0) !== 52 || mem.readU8(data, 1) !== 50 || mem.readU8(data, 2) !== 58 || mem.readU8(data, 3) !== 116 || mem.readU8(data, 4) !== 115 || mem.readU8(data, 5) !== 0) throw new Error("variadic ABI mismatch");
  console.log("NATIVE_FFI_VARIADIC_PASS");
} finally { varFree(data); }
