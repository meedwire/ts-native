// .length of a value whose type is a union of string and an object type (Uint8Array):
// strings answered undefined through the generic property helper.
import { console } from "native:console";
import "native:string";
function lengthOf(value: string | Uint8Array): number {
  return value.length;
}
function lengthOfMaybe(value?: string | Uint8Array | (() => void)): number {
  if (typeof value === "function") return -1;
  if (value !== undefined && value.length > 0) return value.length;
  return 0;
}
console.log(lengthOf("hello"), lengthOf(new Uint8Array(3)), lengthOfMaybe("abc"), lengthOfMaybe(new Uint8Array(2)), lengthOfMaybe(undefined));
console.log("LANGUAGE_UNION_STRING_LENGTH_DONE");
