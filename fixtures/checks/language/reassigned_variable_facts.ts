// What a variable holds at one place says nothing of another: a function called before the assignment, the other side of an `if`,
// the next turn of a loop, a property written later. The output is the one of Node.
import { console } from "native:console";
import "native:string";
class Q { v = 3; }
let s: string | undefined, q: Q | undefined, n: number | undefined, b: boolean | undefined, a: number[] | undefined, z: string | null = null, m: string | number = "t";
let made = 0;
function globals(): void {
  console.log("??", s ?? "f", (q ?? new Q()).v, n ?? 7, b ?? true, (a ?? [9]).length, z ?? "f");
  console.log("||", s || "f", (q || new Q()).v, n || 7, b || true, (a || [9]).length, z || "f");
  console.log("?:", s ? 1 : 0, q ? 1 : 0, n ? 1 : 0, b ? 1 : 0, a ? 1 : 0, z ? 1 : 0);
  console.log("!", !s, !q, !n, !b, !a, !z);
  if (s) console.log("if s"); if (q) console.log("if q"); if (a) console.log("if a"); if (z && s) console.log("if z");
  console.log("+", "x" + s, `y${s}`, "x" + n, `y${b}`, "x" + z, "x" + m);
  console.log("typeof", typeof s, typeof q, typeof n, typeof b, typeof z, typeof m);
  console.log("==", s === "x", s === undefined, q === undefined, n === 3, z === null, n === undefined, m === 5);
  console.log("?.", s?.length, q?.v, a?.length);
  console.log("v", s, n, b, z, m);
}
function branch(on: boolean): void {
  let ls: string | undefined, lq: Q | undefined, ln: number | undefined, lb: boolean | undefined, lm: string | number = 1;
  if (on) { ls = "x"; lq = new Q(); ln = 3; lb = false; lm = "t"; }
  console.log("L??", ls ?? "f", (lq ?? new Q()).v, ln ?? 7, lb ?? true);
  console.log("L||", ls || "f", ln || 7, lb || true, lq ? 1 : 0, !ls, !lq);
  if (lq) console.log("if lq"); if (ls) console.log("if ls");
  console.log("L+", "x" + ls, `y${ls}`, "x" + ln, `y${lb}`, "x" + lm, typeof ls, typeof lm, ls === undefined, lm === 1, ls, ln, lb, lm);
}
function loop(): void {
  let last: string | undefined, seen: Q | undefined;
  for (let i = 0; i < 3; i++) { console.log("loop", last ?? "none", last ? 1 : 0, seen ? 1 : 0, "x" + last); last = "i" + i; seen = new Q(); }
}
function back(): void {
  let v: string | undefined = "x"; const clear = (): void => { v = undefined; };
  console.log(v ?? "f"); clear(); console.log(v ?? "f", v ? 1 : 0, "x" + v);
}
globals(); branch(false); branch(true); loop(); back();
s = "x"; q = new Q(); n = 3; b = false; a = [1]; z = "x"; m = 5; made++;
globals();
function reset(): void { s = undefined; q = undefined; n = undefined; b = undefined; a = undefined; z = null; m = "t"; }
reset(); globals();
console.log("REASSIGNED_VARIABLE_FACTS_DONE");
