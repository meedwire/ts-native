// The values of an object literal run in the order they are written, whatever the order of the type (KNOWN_ISSUES 419).
import { console } from "native:console";
interface Two { a: number; b: number; c?: string }
class Pair { a = 0; b = 0 }
function say(name: string, value: number): number { console.log(name); return value; }
function two(value: Two): Two { return value; }
function back(): Two { return { b: say("returned b", 3), a: say("returned a", 4) }; }
two({ b: say("given b", 1), a: say("given a", 2) });
const typed: Two = { b: say("typed b", 1), a: say("typed a", 2) };
const free = { b: say("free b", 1), a: say("free a", 2) };
const pair: Pair = { b: say("class b", 1), a: say("class a", 2) };
const list: Two[] = [{ b: say("listed b", 1), a: say("listed a", 2) }];
let left = 0;
const counted: Two = { b: ++left, a: ++left };
console.log(String(counted.a) + String(counted.b) + String(typed.a + free.a + pair.a + list.length + back().a));
// With `await` between them, and in an object that the optimizer takes apart.
const told = async (name: string, value: number): Promise<number> => { console.log(name); return value }
async function main(): Promise<void> {
  const both: Two = { b: await told("b", 1), a: await told("a", 2) }
  console.log(both.a, both.b)
  const mixed: Two = { c: "c", b: say("b", 3), a: await told("a", 4) }
  console.log(mixed.a, mixed.b, mixed.c ?? "-")
  let left = 0
  const gone: Two = { b: ++left, a: ++left * 10 }
  console.log(gone.a + gone.b * 100)
}
// What a value changes, the next one sees.
interface Box { v?: number }
function drop(box: Box): number { box.v = undefined; return 0 }
function put(box: Box): number { box.v = 5; return 0 }
function f(): Two { const box: Box = { v: 1 }; return { b: drop(box), a: box.v ?? 9 } }
function g(): Two { const box: Box = { v: 1 }; const two: Two = { b: drop(box), a: box.v ?? 9 }; return two }
function h(): Two { const box: Box = {}; return { b: put(box), a: box.v ?? 9 } }
function i(): Two { const box: Box = { v: 1 }; if (box.v === undefined) return { a: 0, b: 0 }; return { b: drop(box), a: box.v === undefined ? 8 : 1 } }
function j(): Two { let n = 1; const up = (): number => { n = 7; return 0 }; return { b: up(), a: n } }
function k(): Two { let n = 1; return { b: n++, a: n } }
function l(): Two { let n = 1; return { b: (n = 4), a: n * 10 } }
for (const make of [f, g, h, i, j, k, l]) { const { a, b } = make(); console.log(a, b) }
{ const box: Box = { v: 1 }; const two: Two = { b: drop(box), a: box.v ?? 9 }; console.log(two.a, two.b) }
void main()
