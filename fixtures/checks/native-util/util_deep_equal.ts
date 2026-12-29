// util.isDeepStrictEqual and util.types against Node: contents of Map and Set in any order and after a delete, order of the keys,
// a key with undefined, classes, private fields, errors, dates, regular expressions, bytes, -0, NaN and cycles.
import { Buffer } from "native:buffer";
import { console } from "native:console";
import { Date } from "native:date";
import { Map } from "native:map";
import { Set } from "native:set";
import { isDeepStrictEqual, types } from "native:util";

function show(name: string, a: unknown, b: unknown): void {
  console.log(name, isDeepStrictEqual(a, b), isDeepStrictEqual(b, a));
}

class Point {
  x: number;
  constructor(x: number) {
    this.x = x;
  }
}
class Other {
  x: number;
  constructor(x: number) {
    this.x = x;
  }
}
class Secret {
  #hidden: number;
  shown = 1;
  constructor(hidden: number) {
    this.#hidden = hidden;
  }
  read(): number {
    return this.#hidden;
  }
}
interface Link {
  name: string;
  next?: Link;
}

show("numbers", 1, 1);
show("zeros", 0, -0);
show("nan", NaN, NaN);
show("number and text", 1, "1");
show("null and undefined", null, undefined);
show("texts", "aé", "aé");
show("arrays", [1, [2, 3]], [1, [2, 3]]);
show("arrays of other sizes", [1, 2], [1, 2, 3]);
show("zeros in arrays", [0], [-0]);
show("key order", { a: 1, b: [2] }, { b: [2], a: 1 });
show("undefined key", { a: undefined }, {});
show("undefined and other key", { a: undefined }, { b: undefined });
show("array and object", [1], { 0: 1 });
show("empty array and object", [], {});
show("same class", new Point(1), new Point(1));
show("same class, other value", new Point(1), new Point(2));
show("other class", new Point(1), new Other(1));
show("class and plain", new Point(1), { x: 1 });
show("private fields", new Secret(1), new Secret(2));
console.log(new Secret(3).read());

const forward = new Map<string, number>([["a", 1], ["b", 2]]);
const backward = new Map<string, number>([["x", 0], ["b", 2], ["a", 1]]);
show("map with one more", forward, backward);
backward.delete("x");
show("map after a delete", forward, backward);
show("map with other value", forward, new Map<string, number>([["a", 1], ["b", 3]]));
show("map with other key", forward, new Map<string, number>([["a", 1], ["c", 2]]));
show("map with undefined", new Map<string, number | undefined>([["a", undefined]]), new Map<string, number | undefined>([["b", undefined]]));
const many = new Map<number, string>(), same = new Map<number, string>();
for (let at = 0; at < 100; at++) many.set(at, "v" + at);
for (let at = 99; at >= 0; at--) same.set(at, "v" + at);
show("big map", many, same);
same.set(50, "other");
show("big map, one other", many, same);
show("object keys", new Map<object, number>([[{ a: 1 }, 1], [{ a: 2 }, 2]]), new Map<object, number>([[{ a: 2 }, 2], [{ a: 1 }, 1]]));
show("object keys, values changed", new Map<object, number>([[{ a: 1 }, 1], [{ a: 2 }, 2]]), new Map<object, number>([[{ a: 2 }, 1], [{ a: 1 }, 2]]));
show("nan key", new Map<number, number>([[NaN, 1]]), new Map<number, number>([[NaN, 1]]));
show("sets", new Set<number>([1, 2, 3]), new Set<number>([3, 1, 2]));
show("sets that differ", new Set<number>([1, 2]), new Set<number>([1, 3]));
show("sets of objects", new Set<object>([{ a: 1 }, { a: 1 }, { b: 1 }]), new Set<object>([{ b: 1 }, { a: 1 }, { a: 1 }]));
show("sets of objects that differ", new Set<object>([{ a: 1 }, { a: 1 }, { b: 1 }]), new Set<object>([{ b: 1 }, { b: 1 }, { a: 1 }]));
show("map and set", new Map<string, number>(), new Set<string>());

show("dates", new Date(5), new Date(5));
show("dates that differ", new Date(5), new Date(6));
show("invalid dates", new Date(NaN), new Date(NaN));
show("date and object", new Date(5), {});
show("regular expressions", /a/g, /a/g);
show("flags", /a/g, /a/i);
show("source", /a/, /b/);
const moved = /a/g;
moved.lastIndex = 2;
show("lastIndex", moved, /a/g);
show("errors", new Error("a"), new Error("a"));
show("messages", new Error("a"), new Error("b"));
show("error classes", new Error("a"), new TypeError("a"));
show("bytes", new Uint8Array([1, 2]), new Uint8Array([1, 2]));
show("bytes that differ", new Uint8Array([1, 2]), new Uint8Array([1, 3]));
show("kinds of array", new Uint8Array([1]), new Int8Array([1]));
show("buffer and bytes", Buffer.from("a"), new Uint8Array([97]));
show("buffers", Buffer.from("ab"), Buffer.from("ab"));
show("zeros in floats", new Float64Array([0]), new Float64Array([-0]));
show("array buffers", new ArrayBuffer(2), new ArrayBuffer(2));
show("array buffers of other sizes", new ArrayBuffer(2), new ArrayBuffer(3));
const run = (): number => 1;
show("one function", run, run);
show("two functions", run, (): number => 1);
show("promises", Promise.resolve(1), Promise.resolve(2));

const one: Link = { name: "a" }, two: Link = { name: "a" }, three: Link = { name: "b" };
one.next = one;
two.next = two;
three.next = three;
show("cycles", one, two);
show("cycles that differ", one, three);
show("a longer cycle", { name: "a", next: one }, two);
show("no cycle", { name: "a", next: { name: "a" } }, two);

const values: [string, unknown][] = [
  ["date", new Date(0)], ["map", new Map<string, number>()], ["set", new Set<number>()], ["regexp", /a/], ["error", new TypeError("a")],
  ["promise", Promise.resolve(1)], ["bytes", new Uint8Array(1)], ["floats", new Float32Array(1)], ["buffer", Buffer.from("a")], ["view", new DataView(new ArrayBuffer(1))],
  ["array buffer", new ArrayBuffer(1)], ["array", [1]], ["object", { a: 1 }], ["class", new Point(1)], ["function", run], ["null", null], ["undefined", undefined], ["text", "a"], ["number", 1.5],
];
for (const [name, value] of values) {
  console.log(name, types.isDate(value), types.isMap(value), types.isSet(value), types.isRegExp(value), types.isNativeError(value), types.isPromise(value),
    types.isTypedArray(value), types.isUint8Array(value), types.isArrayBufferView(value), types.isDataView(value), types.isArrayBuffer(value), types.isAnyArrayBuffer(value));
}
const unknown: unknown = new Date(86400000);
if (types.isDate(unknown)) console.log(unknown.getTime());
