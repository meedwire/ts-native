// `name` and `length` of a function known by its name: constants of the program (KNOWN_ISSUES 204).
import { console } from "native:console";
import "native:string";
import other, { exported as renamed } from "./function_name/functions.ts";

function plain(a: number, b: string): string { return `${b}${a}`; }
function mixed(a: number, b?: number, c = 1, d?: number): number { return a + (b ?? 0) + c + (d ?? 0); }
function rest(first: number, ...more: readonly number[]): number { return first + more.length; }
function receiver(this: { n: number }, a: number): number { return this.n + a; }
function overloaded(a: number): number;
function overloaded(a: number, b: number): number;
function overloaded(a: number, b = 0): number { return a + b; }
const arrow = (a: number): number => a;
const wrapped = ((a: number, b: number): number => a + b) satisfies (a: number, b: number) => number;
const inner = function own(): number { return 1; };
const later = async ({ a }: { a: number }, [b]: readonly number[]): Promise<number> => a + (b ?? 0);
async function* walk(n: number): AsyncGenerator<number> { yield n; }

console.log(plain.name, plain.length, mixed.name, mixed.length, rest.name, rest.length, receiver.name, receiver.length);
console.log(overloaded.name, overloaded.length, arrow.name, arrow.length, wrapped.name, wrapped.length, inner.name, inner.length);
console.log(later.name, later.length, walk.name, walk.length, renamed.name, renamed.length, other.name, other.length);
class Uses { static readonly from = plain.name; tell(): string { const local = (): void => {}; return `${local.name}:${local.length}:${Uses.from}`; } }
console.log(new Uses().tell(), plain.name.length, `${arrow.length + 1}`);
async function main(): Promise<void> {
  function nested(a: number, b: number): number { return a + b; }
  await null;
  console.log(nested.name, nested.length, nested(1, 2), main.name);
  try { throw new Error(main.name); } catch (error) { console.log(error instanceof Error ? error.message : ""); }
  console.log("FUNCTION_NAME_DONE");
}
void main();
