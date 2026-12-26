// Every read and write of a name keeps the shape it saw there: the same line has to answer right when the next object
// is of another class, has the name at another place, gained a key, lacks the name, or is no object at all.
import "native:string";
import { console } from "native:console";

class Node { tag = "node"; x: number; y = 0; constructor(x: number) { this.x = x; } area(): number { return this.x * 10; } label(): string { return this.tag + String(this.x) + "," + String(this.y); } }
class Leaf extends Node { color = "red"; constructor(x: number) { super(x); this.tag = "leaf"; } area(): number { return this.x + 1; } }
class Deep extends Leaf { z = 7; area(): number { return super.area() + this.z; } }
interface Point { x: number; y: number }
interface Loose { a: number; b?: number; c?: string }

function xOf(p: Point): number { return p.x; }
function move(p: Point, by: number): void { p.x = p.x + by; p.y = by; }
const mixed: Point[] = [new Node(1), { x: 2, y: 5 }, new Leaf(3), { y: 6, x: 4 }, new Deep(5), new Node(6)];
let line = "";
for (let round = 0; round < 3; round++) {
  for (const p of mixed) { move(p, round); line += String(xOf(p)) + ":" + String(p.y) + " "; }
}
console.log(line);

const nodes: Node[] = [new Node(1), new Leaf(2), new Deep(3), new Node(4)];
let sum = 0;
for (const n of nodes) { n.y = n.area(); sum += n.y; }
console.log(String(sum) + " " + nodes.map((n) => n.label()).join(" "));

// An optional field written by name becomes present, and one never written stays absent.
const loose: Loose[] = [{ a: 1 }, { a: 2, b: 3 }, { a: 4, c: "c" }];
for (const l of loose) { if (l.a > 1) l.b = l.a * 2; }
console.log(loose.map((l) => String("b" in l) + String(l.b) + String(l.c)).join(" "));

// Keys gained after creation live elsewhere.
const bag: Record<string, number> = { one: 1 };
const other: Record<string, number> = { one: 5, two: 6 };
for (let i = 0; i < 3; i++) { for (const r of [bag, other]) { r.two = (r.two ?? 0) + 1; r.three = i; } }
console.log(String(bag.one) + String(bag.two) + String(bag.three) + " " + String(other.one) + String(other.two) + String(other.three));

// Values that are no objects, on the same line as one.
type Sized = string | { length: number } | number[];
function lengthOf(v: Sized): number { return v.length; }
const sized: Sized[] = [{ length: 9 }, "four", [1, 2], { length: 8 }, "", []];
console.log(sized.map((v) => String(lengthOf(v))).join(" "));
function nameOf(v: { name?: string } | null | undefined): string { return v?.name ?? "none"; }
console.log([nameOf({ name: "a" }), nameOf(null), nameOf({}), nameOf(undefined), nameOf({ name: "b" })].join(" "));

// A write whose value is computed by code that changes the receiver's class of object on the way.
let turn: Node = new Node(1);
function swap(): number { turn = new Deep(turn.x + 1); return turn.x; }
for (let i = 0; i < 4; i++) { const before = turn; before.y = swap(); line = before.label(); }
console.log(line + " " + turn.label() + " " + String(turn.area()));
