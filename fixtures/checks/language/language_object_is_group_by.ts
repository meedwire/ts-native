// Object.is (NaN, -0 by each route), hasOwnProperty (absent optional field, added key, method of a class, the type's own
// method of that name) and Object.groupBy (order of the keys, each kind of list, a callback that throws). Compared with Node.
import "native:string";
import { console } from "native:console";
import { JSON } from "native:json";
import { Set } from "native:set";

function line(...parts: unknown[]): void { console.log(parts.map((one) => String(one)).join(" ")); }
// Object.is
const nan = Number("x"), zero = 0, negative = -0;
const box: { v: unknown } = { v: nan };
line(Object.is(NaN, nan), Object.is(box.v, NaN), Object.is(0, -0), Object.is(negative, -0), Object.is(zero * -1, -0), Object.is(Math.round(-0.4), -0), Object.is(Math.round(-0.4), 0), Object.is(0, zero));
line(Object.is(0.5, 1 / 2), Object.is("a" + String(2), "a2"), Object.is("a", "b"), Object.is(box, box), Object.is({}, {}), Object.is(null, undefined), Object.is(undefined, undefined), Object.is(1, true), Object.is(Infinity, 1 / 0), Object.is([], []), Object.is(1, "1"));

// hasOwnProperty
class Point { x = 1; private y = 2; sum(): number { return this.x + this.y; } }
const plain: { a: number; b?: string } = { a: 1 };
const added: Record<string, number> = { one: 1 };
added["two"] = 2;
line(plain.hasOwnProperty("a"), plain.hasOwnProperty("b"), plain.hasOwnProperty("toString"), added.hasOwnProperty("two"), added.hasOwnProperty("three"));
line(new Point().hasOwnProperty("x"), new Point().hasOwnProperty("sum"), [7, 8].hasOwnProperty(1), [7, 8].hasOwnProperty("2"), [7].hasOwnProperty("length"));
line(Object.prototype.hasOwnProperty.call(plain, "a"), Object.prototype.hasOwnProperty.call(added, "zz"), Object.hasOwn([1], "length"));
class Own { hasOwnProperty(key: string): boolean { return key === "mine"; } }
line(new Own().hasOwnProperty("mine"), new Own().hasOwnProperty("x"));

// Object.groupBy
interface Item { name: string; kind: "fruit" | "root"; count: number }
const items: Item[] = [{ name: "maçã", kind: "fruit", count: 1 }, { name: "rabanete", kind: "root", count: 2 }, { name: "pera", kind: "fruit", count: 3 }];
const byKind = Object.groupBy(items, (one) => one.kind);
line(Object.keys(byKind).join(), byKind.fruit?.map((one) => one.name).join(), byKind.root?.length, byKind["fruit"]?.[1]?.count);
const parity = Object.groupBy([5, 2, 3, 4], (v, index) => index === 3 ? "last" : v % 2 === 0 ? "par" : "ímpar");
line(JSON.stringify(parity), parity.par?.length, Object.hasOwn(parity, "nada"));
const byNumber = Object.groupBy([10, 1, 2, 12], (v) => v);
line(Object.keys(byNumber).join(), byNumber[10]?.join());
const none = Object.groupBy([] as string[], (text) => text);
line(Object.keys(none).length, none["x"] === undefined);
line(JSON.stringify(Object.groupBy("abca", (c) => c)), JSON.stringify(Object.groupBy([...new Set<number>([1, 2, 3])], (v) => v > 1 ? "big" : "small")), JSON.stringify(Object.groupBy(new Uint8Array([1, 2, 1]), (v) => v)));
try {
  Object.groupBy([1], (): string => { throw new RangeError("callback"); });
} catch (error) { line(error instanceof RangeError ? error.message : "?"); }
for (const [kind, list] of Object.entries(byKind)) line(kind, list?.length);
// What an object has by each route, asked with a key that is only known here.
class Base { a = 1; m(): number { return 1; } }
class Derived extends Base { b?: number; }
interface Loose { a?: number; b?: string }
const base = new Base(), derived = new Derived(), loose: Loose = { b: "x" }, table: Record<string, number> = {}, bare: Record<string, number> = Object.create(null);
const literal = { x: 1, get y(): number { return 2; }, u: undefined }, list = [1, 2];
table["k"] = 1; table["10"] = 2; bare["z"] = 1; loose.a = 1; delete loose.b;
function asked(name: string, has: (key: string) => boolean): void { line(name, ["a", "b", "m", "x", "y", "u", "k", "10", "0", "1", "2", "z", "length", "é", ""].filter(has).join()); }
asked("base", (k) => base.hasOwnProperty(k)); asked("derived", (k) => derived.hasOwnProperty(k)); asked("literal", (k) => literal.hasOwnProperty(k));
asked("loose", (k) => loose.hasOwnProperty(k)); asked("table", (k) => table.hasOwnProperty(k)); asked("list", (k) => list.hasOwnProperty(k));
asked("bare", (k) => Object.prototype.hasOwnProperty.call(bare, k)); asked("spread", (k) => ({ ...base, ...table }).hasOwnProperty(k));
// More groups than the table of the keys starts with.
const wide = Object.groupBy(Array.from({ length: 5000 }, (_, i) => i), (n) => `g${(n * 7919) % 701}`);
let sum = 0, groups = 0;
for (const [key, some] of Object.entries(wide)) { groups++; for (const one of some ?? []) sum = (sum * 31 + one + key.length) % 1000000007; }
line(groups, sum);
// `===` when one side is never 0 nor NaN.
const three: number = Math.random() < 2 ? 3 : 0, word: string = Math.random() < 2 ? "w" : "";
line(Object.is(three, 3), Object.is(word, "w"), Object.is(list, list), Object.is(three - 3, 0), Object.is(-0, three - 3), Object.is(word === "w", true));
// Keys made here: a slice, a sum, a split; and an object with many keys, that loses some.
const many: Record<string, number> = {}, whole = "xab,name,k49z", cut = [whole.slice(1, 2), whole.slice(1, 3), "k" + String(49), ...whole.split(","), whole.slice(9, 12), "a\0b"];
for (let i = 0; i < 50; i++) Object.assign(many, Object.fromEntries([[`k${i}`, i]]));
Object.assign(many, Object.fromEntries([["ab", 1]]));
line("made", cut.map((k) => `${base.hasOwnProperty(k)}/${many.hasOwnProperty(k)}/${({ a: 1, name: 2, k49: 3 }).hasOwnProperty(k)}`).join(" "));
let had = 0;
for (let i = 0; i < 60; i++) if (many.hasOwnProperty(`k${i}`)) had++;
line(had);
