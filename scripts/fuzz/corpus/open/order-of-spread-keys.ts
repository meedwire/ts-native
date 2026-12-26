// The keys of `{ ...one, x }` when `one` already has `x`: its place is that of `one`. Found while reducing seed 6, 2026-12-25; `x` went to the end.
import { console } from "native:console";
import { JSON } from "native:json";
console.log("program order-of-spread-keys");
interface Point { x: number; y: number }
function make(x: number, y: number): Point { return { x, y }; }
const point = make(4, 5), kept = { ...point, x: 7 }, typed: Point = { ...point, x: 8 };
function moved(): Point { const out = { ...point, x: 9 }; return out; }
console.log(JSON.stringify(kept) + " " + Object.keys(kept).join(","));
console.log(JSON.stringify(typed));
console.log(JSON.stringify(moved()));
class Dot { extra = 1; tag: string; y: number; x: number; constructor(x: number, y: number, tag: string) { this.x = x; this.y = y; this.tag = tag; } }
interface Tagged { x: number; y: number; tag: string }
function whole(value: Tagged): Tagged { return value; }
const dot: Tagged = { ...whole(new Dot(7, 8, "t")), tag: "u" };
console.log(JSON.stringify(dot));
console.log(JSON.stringify({ ...whole(new Dot(7, 8, "t")), tag: "u" }));
