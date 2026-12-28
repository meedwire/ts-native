// Object.keys/values/entries walk an object once, by the position of its slots. Every kind of object that changes the order or the set of
// keys against its slots gives the same as in JavaScript: keys added later, optional fields absent, deleted keys, array indices in and out
// of order, accessors, class instances, private fields. Compared with Node.
import { console } from "native:console";
import "native:string";

function text(value: unknown): string {
  if (typeof value === "string") return `'${value}'`;
  if (Array.isArray(value)) return `[${value.map((item: unknown) => text(item)).join(",")}]`;
  if (typeof value === "object" && value !== null) return `{${text(Object.entries(value))}}`;
  return String(value);
}
function show(label: string, value: object): void {
  console.log(`${label}: ${text(Object.keys(value))} ${text(Object.values(value))} ${text(Object.entries(value))}`);
}

interface Row { id: number; name?: string; price?: number | undefined; tags: string[]; last?: boolean }

show("empty", {});
show("literal", { b: 1, a: "x", c: null, d: true, e: 1.5, f: -7, g: [1, 2], h: { i: 1 } });
const rows: Row[] = [
  { id: 1, tags: [] },
  { id: 2, name: "n", tags: ["t"] },
  { id: 3, price: 2.5, tags: [], last: false },
  { id: 4, name: "all", price: 1, tags: ["a", "b"], last: true },
];
for (const row of rows) show("optional", row);

function made(size: number, name: (at: number) => string): Record<string, unknown> {
  const pairs: [string, unknown][] = [];
  for (let at = 0; at < size; at++) pairs.push([name(at), at % 3 === 0 ? "t" + at : at / 2]);
  return Object.fromEntries(pairs);
}
show("grown", made(20, (at) => "k" + at));

type Loose = { gone?: number; stays: number; name?: string };
const loose: Loose = { gone: 1, stays: 2, name: "n" };
const open: Record<string, unknown> = loose;
open["later"] = 3;
delete loose.gone;
show("deleted", loose);
const row = rows[3]!;
delete row.name;
show("deleted optional", row);

const typed: Record<string, unknown> = { ...rows[2]! };
typed["added"] = "later";
show("typed and added", typed);

const ascending = made(6, (at) => "" + at * 10);
ascending["z"] = 9;
show("ascending indices", ascending);
show("descending indices", made(6, (at) => "" + (50 - at * 10)));
const mixed: Record<string, number> = { z: 1, "2": 2, "1": 3, "01": 4, "4294967295": 5 };
mixed["0"] = 6;
show("mixed indices", mixed);
show("index after a name", { a: 1, "7": 2 });
show("underscore", { _a: 1, __proto: 2, __classy: 3 });

let reads = 0;
show("accessor", { x: 1, get y(): number { reads += 1; return reads; }, set y(next: number) { reads = next; }, z: 3 });

class Point {
  x = 1;
  #hidden = 5;
  y: string | undefined = undefined;
  total(): number { return this.x + this.#hidden; }
}
const point = new Point();
console.log(Object.keys(point).join(",") + " " + Object.values(point).length + " " + Object.entries(point).map((entry) => entry[0]).join(",") + " " + point.total());

// The lists are new ones: writing in them does not reach the object, nor the next list.
const source: Record<string, unknown> = { p: 1, q: 2 };
const keys = Object.keys(source);
keys.push("extra");
keys[0] = "changed";
const values = Object.values(source);
values[0] = 100;
values.push(3);
const entries = Object.entries(source);
entries[0]![1] = 200;
entries.push(["r", 4]);
console.log(keys.join(",") + " " + values.join(",") + " " + entries.map((entry) => entry.join("=")).join(","));
show("untouched", source);
console.log(text(Object.entries("ab")) + text(Object.values([5, 6])) + text(Object.entries([7])));

// Values that only the lists hold survive the objects.
const kept: unknown[] = [];
for (let round = 0; round < 3000; round++) {
  const each: Record<string, unknown> = { text: "v" + round, inner: { round } };
  each["more"] = ["m" + round];
  if (round % 1000 === 0) kept.push(Object.values(each), Object.entries(each));
}
console.log(text(kept));
