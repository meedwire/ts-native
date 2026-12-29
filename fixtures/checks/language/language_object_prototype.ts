import { console } from "native:console";
import { Date } from "native:date";
import { Map } from "native:map";

class A { n = 1; }
class B extends A { m(): number { return 2; } }
class Plain { constructor(readonly x: number) {} }
class Failure extends Error { code = 7; constructor(text: string) { super(text); Object.setPrototypeOf(this, new.target.prototype); this.name = "Failure"; } }
class Late extends TypeError { constructor(text: string) { super(text); Object.setPrototypeOf(this, Late.prototype); } }
function yes(label: string, value: boolean): void { console.log(`${label} ${value}`); }

// isPlainObject, as the libraries write it.
function isPlain(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || prototype === Object.prototype;
}
function isPlainByChain(value: object): boolean {
  let last: object = value, next = Object.getPrototypeOf(last);
  while (next !== null) { last = next; next = Object.getPrototypeOf(last); }
  return Object.getPrototypeOf(value) === last;
}
const empty: Record<string, number> = Object.create(null);
const samples: [string, object][] = [
  ["literal", { a: 1 }], ["none", empty], ["list", [1]], ["A", new A()], ["B", new B()], ["Plain", new Plain(1)], ["date", new Date(0)], ["map", new Map<string, number>()],
  ["error", new Error("x")], ["type error", new TypeError("x")], ["own error", new Failure("x")], ["function", () => 1], ["regexp", /a/], ["bytes", new Uint8Array(1)], ["nothing", {}],
];
for (const [name, value] of samples) console.log(`${name} ${isPlain(value)} ${isPlainByChain(value)} ${Object.getPrototypeOf(value) === null}`);
for (const [name, value] of samples) console.log(`${name}: ${samples.filter(([, other]) => Object.getPrototypeOf(other) === Object.getPrototypeOf(value)).map(([other]) => other).join()}`);
yes("instance", Object.getPrototypeOf(new B()) === B.prototype && Object.getPrototypeOf(new B()) !== A.prototype && Object.getPrototypeOf(new A()) === A.prototype);
yes("class", Object.getPrototypeOf(B) === A && Object.getPrototypeOf(A) === Object.getPrototypeOf(isPlain));
yes("primitive", Object.getPrototypeOf("a") === Object.getPrototypeOf("b") && Object.getPrototypeOf(1) !== Object.getPrototypeOf("b") && Object.getPrototypeOf(true) !== Object.prototype);
for (const nothing of [null, undefined]) try { Object.getPrototypeOf(nothing); console.log("?"); } catch (e) { console.log(`${e instanceof TypeError}`); }

// create(null), setPrototypeOf
empty["a"] = 1; empty["toString"] = 2;
console.log(`${Object.keys(empty).join()} ${"constructor" in empty} ${empty["toString"]} ${typeof Object.create(null)} ${Object.getPrototypeOf(Object.groupBy([1], () => "k")) === null}`);
const o = { a: 1 };
yes("null", Object.getPrototypeOf(Object.setPrototypeOf(o, null)) === null && o.a === 1);
yes("back", Object.getPrototypeOf(Object.setPrototypeOf(o, Object.prototype)) === Object.prototype);
const failure = new Failure("bad");
console.log(`${failure instanceof Failure} ${failure instanceof Error} ${failure.message} ${failure.code} ${failure.name} ${new Late("l") instanceof Late} ${Object.getPrototypeOf(new Late("l")) === Late.prototype}`);

// defineProperty
let turns = 0;
const make = (): { a: number; s?: string } => { turns++; return { a: 1 }; };
const made = Object.defineProperty(make(), "a", { value: turns + 1 });
console.log(`${made.a} ${turns}`);
Object.defineProperty(made, "s", { value: "x", writable: true, enumerable: true, configurable: true });
made.s += "y";
console.log(`${made.s} ${Object.keys(made).join()}`);
const words: Record<string, number> = {};
Object.defineProperty(words, "k", { value: 1.5, writable: true, enumerable: true, configurable: true });
console.log(`${words["k"]} ${Object.keys(words).join()}`);
const instance = new B();
Object.defineProperty(instance, "n", { value: 9 });
console.log(`${instance.n + instance.m()}`);
