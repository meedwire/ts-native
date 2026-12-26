// Typed access without a shape guard where the object provably has the
// layout (a literal written in another key order, a const, a function whose
// returns are all literals, a conditional of two), and with the guard where a
// wider object can arrive (a const holding a wider object, a parameter, a
// function returning a wider object). Every read and write must hold. Compared
// with Node.
import { console } from "native:console";
import "native:string";

type Point = { x: number; y: number };
type Labeled = { label?: string; x: number };

function make(flag: boolean): Point {
  if (flag) return { x: 10, y: 20 };
  return { y: 40, x: 30 };
}

const reordered: Point = { y: 2, x: 1 };
const made = make(true);
const other = make(false);
const picked: Point = reordered.x > 0 ? { x: 5, y: 6 } : { y: 8, x: 7 };
const wide = { z: 99, y: 12, x: 11 };
const narrowed: Point = wide;

function widePoint(): Point {
  return wide;
}

function sum(point: Point): number {
  return point.x * 100 + point.y;
}

reordered.x = reordered.x + 1;
narrowed.y = narrowed.y + 1;
console.log("reordered " + reordered.x + " " + reordered.y);
console.log("made " + made.x + " " + made.y + " other " + other.x + " " + other.y);
console.log("picked " + picked.x + " " + picked.y);
console.log("narrowed " + narrowed.x + " " + narrowed.y + " wide.y " + wide.y + " wide.z " + wide.z);
console.log("widePoint " + widePoint().x + " " + widePoint().y);
console.log("sum " + sum(reordered) + " " + sum(made) + " " + sum(wide) + " " + sum({ y: 3, x: 4 }));

const labeled: Labeled = { x: 1 };
const named: Labeled = { label: "a", x: 2 };
console.log("labeled " + labeled.x + " " + (labeled.label === undefined ? "none" : labeled.label) + " named " + named.x + " " + named.label);
