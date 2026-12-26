// `@abi("c")` was removed: a C ABI export is registered with `abi.c(fn)`.
import { abi } from "native:ffi";
@abi("c")
function legacyEntry(value: number): number { return value; }
