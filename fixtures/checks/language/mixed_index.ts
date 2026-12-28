// Text, lists and typed arrays keep their elements each in its own way: `v[0]` of a value that may be two of them read `undefined`.
import { console } from "native:console";

function first(value: number[] | Uint8Array): number | undefined {
  return value[0];
}
function letter(value: string | string[]): string | undefined {
  return value[0];
}
function initial<T extends string>(value: T): string | undefined {
  return value[0];
}
function plain<T extends string>(value: T): string {
  return value.anchor("x");
}
console.log(first([1]), letter("a"), initial("b"), plain("c"));
