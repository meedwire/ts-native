// The fields of `{ b: …, a: … }` run in the order they are written, not in that of the type. Found by seed 49, 2026-12-25; `a` ran first.
import { console } from "native:console";
console.log("program order-in-object-literal");
interface Two { a: number; b: number }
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
