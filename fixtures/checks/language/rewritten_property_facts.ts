// What the literal of an object gives a property is what it holds only until something writes it: in place, by another name of the
// object, in a closure, in another function. The output is the one of Node.
import { console } from "native:console";
import "native:string";
function keysOf(add: boolean): void {
  const o: { a?: number; b?: number; c?: number } = { a: 1 };
  if (add) { o.b = 2; o.c = 3; }
  let out = ""; for (const k in o) out += k; console.log("in", out);
  const deep: { in: { x?: number; y?: number } } = { in: { x: 1 } }; if (add) deep.in = { x: 1, y: 2 }; out = "";
  for (const k in deep.in) out += k; console.log("deep", out);
  const table: Record<string, number | string> = { a: 1 }; if (add) { table["b"] = "t"; table["a"] = "u"; }
  out = ""; for (const k in table) out += k; console.log("table", out, "x" + table["a"], typeof table["a"], table.a === 1);
}
function nested(change: boolean): void {
  const o: { p: { s: string | undefined; f: () => string | number } } = { p: { s: "x", f: () => "one" } };
  if (change) { o.p.s = undefined; o.p.f = () => 5; }
  console.log(o.p.s ?? "f", o.p.f(), typeof o.p.f(), o.p.s ? 1 : 0);
  const q = o.p; if (change) q.s = "back"; console.log(o.p.s ?? "f", "y" + o.p.s, "n" + o.p.f());
  if (change) o.p = { s: undefined, f: () => 2 }; console.log(o.p.s ?? "f", o.p.f());
}
function arrays(change: boolean): void {
  const a: (string | number | undefined)[] = ["x", 1]; if (change) { a[0] = undefined; a[1] = "t"; a.push(9); }
  console.log(a[0] ?? "f", "z" + a[1], typeof a[1], a.length, a[2] ?? "none");
  const b = a; if (change) b.length = 1; console.log(a.length, a[1] ?? "gone");
  const k = change ? 0 : 1; a[k] = "k"; console.log(a[0] ?? "f", a[1] ?? "g");
}
function captured(change: boolean): void {
  const o: { s: string | undefined } = { s: "x" }; let t: string | number | undefined = "t"; let list: number[] = [1];
  const go = (): void => { o.s = undefined; t = 4; list = [1, 2, 3]; };
  const tell = (): void => { console.log(o.s ?? "f", t ?? "f", typeof t, "s" + t, list.length, o.s ? 1 : 0); };
  tell(); if (change) go(); tell(); t = undefined; tell(); t = "z"; tell();
}
function swapped(o: { s: string | number }): void { o.s = 7; }
function passed(): void { const o: { s: string | number } = { s: "x" }; swapped(o); console.log("p" + o.s, typeof o.s, o.s === "x"); const l: { s: string | number }[] = [{ s: "a" }]; for (const e of l) swapped(e); console.log(typeof l[0]!.s); }
const kinds: { a: () => string | number; b: () => string | number } = { a: () => "a", b: () => "b" };
function setKind(name: "a" | "b"): void { kinds[name] = () => 3; }
console.log(typeof kinds["a"]!()); setKind("a"); console.log(typeof kinds["a"]!(), "k" + kinds["a"]!());
for (const on of [false, true, false]) { keysOf(on); nested(on); arrays(on); captured(on); passed(); }
async function later(): Promise<void> { let s: string | undefined = "x"; await Promise.resolve(); console.log(s ?? "f"); s = undefined; await Promise.resolve(); console.log(s ?? "f", s ? 1 : 0); }
later();
console.log("REWRITTEN_PROPERTY_FACTS_DONE");
