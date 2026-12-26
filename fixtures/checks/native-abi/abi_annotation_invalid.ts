import { abi } from "native:ffi";
@abi("value", "raw-bogus")
function invalidEntry(value: number): number { return value; }
