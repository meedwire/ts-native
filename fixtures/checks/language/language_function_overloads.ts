// Overload signatures have no runtime body: only the implementation is
// compiled (a top-level function, an exported one and a nested one), and a
// call picks no signature at run time. Compared with Node.
import { console } from "native:console";
import "native:string";

function describe(value: number): string;
function describe(value: string, times: number): string;
function describe(value: number | string, times?: number): string {
  if (typeof value === "number") return "number " + value;
  return "string " + value.repeat(times ?? 1);
}

export function wrap(): () => undefined;
export function wrap<R>(fn: () => R): () => R;
export function wrap<R>(fn?: () => R): () => R | undefined {
  return (): R | undefined => (fn === undefined ? undefined : fn());
}

function outer(flag: boolean): string {
  function inner(value: boolean): string;
  function inner(value: number): string;
  function inner(value: boolean | number): string {
    return typeof value === "boolean" ? "bool " + value : "num " + value;
  }
  return inner(flag) + " " + inner(7);
}

console.log(describe(3) + " | " + describe("ab", 2));
console.log(String(wrap()()) + " | " + wrap((): number => 42)());
console.log(outer(true));
