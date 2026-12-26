// `new Array<T>(...)` with its elements, and `new Array<T>(n).fill(v)`: a list with no hole in it.
import { console } from "native:console";

const zeros = new Array<number>(4).fill(0);
zeros[2] = 1.5;
console.log(zeros.length, zeros.join(","));

const none = new Array<string>();
none.push("a");
console.log(none.length, none.join(","), new Array<string>("b").join("+"), new Array<number>(1, 2, 3).join("+"), Array<boolean>(true, false).join("+"));

interface Point { x: number; y: number }
const origin: Point = { x: 0, y: 0 };
const same = (new Array<Point>(2)).fill(origin);
origin.x = 7;
console.log(same.map((point) => point.x).join(","), same[0] === same[1]);

const order: string[] = [];
const told = (name: string, value: number): number => { order.push(name); return value; };
const rows = new Array<number>(told("length", 2)).fill(told("value", 9));
console.log(order.join(","), rows.join(","), new Array<number>(0).fill(1).length);

function sized(length: number): string {
  try { return `${new Array<number>(length).fill(0).length}`; } catch (error) { return error instanceof RangeError ? `${error.name}: ${error.message}` : "other"; }
}
console.log(sized(3), sized(-1), sized(1.5), sized(NaN));

const grid = Array.from({ length: 2 }, () => new Array<number>(3).fill(0));
grid[1]![2] = 5;
console.log(grid.map((row) => row.join("")).join("/"));

// A class of the program with the name is of the program.
function own(): string {
  class Array { constructor(readonly size: number) {} }
  return `${new Array(3).size}`;
}
console.log(own());
