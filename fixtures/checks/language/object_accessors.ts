// `get` and `set` in an object literal: read and written as a field, by its own type, by a type with the field, by name and in the lists of keys.
import { console } from "native:console";
import { JSON } from "native:json";
import "native:string";

function show(label: string, value: unknown): void {
  console.log(`${label}: ${JSON.stringify(value)}`);
}

let reads = 0;
const counter = {
  step: 2,
  total: 10,
  get double(): number { reads += 1; return this.total * 2; },
  get value(): number { return this.total; },
  set value(next: number) { this.total = next + this.step; },
  bump(): number { this.value = this.value + 1; return this.value; },
};
show("read", [counter.double, counter.value]);
counter.value = 5;
show("write", [counter.total, counter.value]);
counter.value += 10;
counter.value++;
show("compound", [counter.total, counter.value]);
show("method", counter.bump());
reads = 0;
const { double, value: renamed } = counter;
show("destructured", [double, renamed, reads]);

// By a type that says the member is a field.
interface Point { x: number; y: number; label?: string }
function sum(point: Point): number { return point.x + point.y; }
let wide = 3;
const live: Point = { get x() { return wide; }, set x(next: number) { wide = next; }, y: 4 };
show("typed", [sum(live), live.x, live.label]);
live.x = 20;
live.x += 1;
show("typed write", [wide, sum(live)]);
const points: Point[] = [live, { x: 1, y: 1 }, { get x() { return 7; }, y: 1, get label() { return "g"; } }];
show("list", points.map((point) => `${sum(point)}${point.label ?? "-"}`));
const mixed = [{ get size() { return 1; } }, { size: 2 }];
show("mixed", mixed.map((one) => one.size));

// The lists of keys, and what goes by name.
const listed = { first: 1, get second() { return "two"; }, third: [3], set only(_: number) { reads += 1; } };
show("keys", Object.keys(listed));
show("entries", Object.entries(listed));
show("json", listed);
show("nested json", { inner: live, list: [counter] });
show("in", ["second" in listed, "only" in listed, "none" in listed]);
const seen: string[] = [];
for (const key in listed) seen.push(key);
show("for in", seen);
function pick(key: "first" | "second"): number | string { return listed[key]; }
show("by key", [pick("second"), pick("first"), counter["value"]]);
listed.only = 4;
show("setter only", [reads, listed.only]);

// A copy has a field with the value of that moment.
wide = 1;
const copy = { ...live, extra: true };
const counterCopy = { ...counter };
wide = 2;
copy.x = 9;
show("copy", [copy, wide, live.x]);
counterCopy.value = 100;
show("copy of a pair", [counterCopy.value, counterCopy.total, counterCopy.bump(), counter.value]);
const assigned = Object.assign({ y: 0 }, live);
show("assigned", assigned);
Object.assign(live, { x: 33 });
show("assigned to a setter", wide);

// No setter: the write throws.
const fixed: { size: number } = { get size() { return 1; } };
try {
  fixed.size = 2;
  console.log("not reached");
} catch (caught) {
  show("read only", [caught instanceof TypeError, caught instanceof Error ? caught.message : "", fixed.size]);
}

// An exception goes through, and `finally` runs.
const failing = { get bad(): number { throw new RangeError("from get"); }, set bad(_: number) { throw new RangeError("from set"); } };
function attempt(target: { bad: number }, write: boolean): string {
  try {
    if (write) target.bad = 1;
    return `${target.bad}`;
  } catch (caught) {
    return caught instanceof RangeError ? caught.message : "other";
  } finally {
    reads += 1;
  }
}
reads = 0;
show("exception", [attempt(failing, false), attempt(failing, true), attempt({ bad: 5 }, false), reads]);
try { show("never", failing.bad); } catch (caught) { show("direct", caught instanceof RangeError); }

// Each object has its own, with what it captured; a collection in the middle; a receiver evaluated once.
function make(start: number): { readonly now: string; next: number } {
  let state = start;
  return { get now() { return `s${state}`; }, get next() { state += 1; return state; }, set next(to: number) { state = to; } };
}
const one = make(1), two = make(50);
let text = "";
for (let at = 0; at < 20000; at++) text = `${one.now}${two.now}${at}`.slice(0, 40);
two.next = 70;
show("captured", [one.next, one.next, one.now, two.next, text]);
let made = 0;
function giveOne(): { readonly now: string; next: number } { made += 1; return one; }
show("receiver", [giveOne().now, giveOne().next, made]);
const chain = { get inner() { reads += 1; return { get list() { return [1, 2]; }, name: "deep" }; } };
reads = 0;
show("chain", [chain.inner.name, chain.inner.list.length, chain.inner.list.map((n) => n * 2), reads]);
const maybe: { readonly now: string; next: number } | undefined = made > 0 ? one : undefined;
show("optional", [maybe?.now, maybe?.next]);

// A class may take the object, and a key given by a constant.
const KEY = "answer";
class Holder {
  constructor(readonly source: { readonly now: string }) {}
  get text(): string { return this.source.now; }
}
const keyed = { get [KEY]() { return 42; }, get "with-dash"() { return "dash"; } };
show("others", [new Holder(two).text, keyed.answer, keyed["with-dash"], Object.keys(keyed)]);

// A union of objects with the field and with the getter, a generic, a rest, and a key deleted.
type Shape = { kind: "a"; readonly size: number } | { kind: "b"; readonly size: number; extra: string };
const shapes: Shape[] = [{ kind: "a", get size() { return 3; } }, { kind: "b", size: 4, extra: "e" }, { kind: "b", get size() { return 5; }, extra: "f" }];
show("union", shapes.map((shape) => shape.kind === "a" ? shape.size : shape.size + shape.extra.length));
function advance<T extends { value: number }>(box: T): number { box.value += 1; return box.value; }
let stored = 0;
show("generic", [advance({ get value() { return stored * 2; }, set value(next: number) { stored = next; } }), advance({ value: 1 })]);
const { plain, ...others } = { plain: 1, get other() { return "r"; } };
show("object rest", [plain, others]);
const removable: { a?: number } = { get a() { return 7; } };
show("before delete", ["a" in removable, removable.a]);
delete removable.a;
show("after delete", ["a" in removable, removable.a ?? "none"]);
removable.a = 8;
show("written again", removable.a);

// Inside an async function, across an `await`.
async function later(): Promise<void> {
  let count = 0;
  const box = {
    get count() { return count; },
    set count(next: number) { count = next; },
    async grow(): Promise<number> { await Promise.resolve(); this.count += 5; return this.count; },
  };
  box.count = await Promise.resolve(3);
  show("async", [await box.grow(), box.count, count, { ...box }.count]);
}
void later();
