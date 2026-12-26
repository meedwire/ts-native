import { abi } from "native:ffi";
@abi("value")
function brokenEntry(value: number): number {
  const wrong: number = "wrong";
  return value + wrong;
}
