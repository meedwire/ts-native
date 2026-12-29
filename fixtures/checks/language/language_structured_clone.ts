import { console } from "native:console";
import { Date } from "native:date";
import { JSON } from "native:json";
import { Map } from "native:map";
import { Set } from "native:set";

interface Address { street: string; tags: string[]; zip?: string }
interface Person { name: string; age: number; ratio: number; address: Address; friend?: Person | null }
interface Node2 { id: number; next: Node2 | null; twin: Node2 | null }

function check(label: string, ok: boolean): void { console.log(`${label} ${ok}`); }

const person: Person = { name: "Zoé 😀", age: 3, ratio: 0.5, address: { street: "Rua A", tags: ["x", "y"] } };
const copy = structuredClone(person);
copy.address.tags.push("z");
copy.name += "!";
copy.address.zip = "1";
console.log(`${person.name} ${person.address.tags.join()} ${person.address.zip} ${copy.name} ${copy.age + copy.ratio} ${copy.address.tags.join()} ${copy.address.zip}`);
console.log(`${JSON.stringify(person)} ${JSON.stringify(copy)} ${"friend" in copy} ${Object.keys(copy).join()}`);
check("new objects", copy !== person && copy.address !== person.address && copy.address.tags !== person.address.tags);

// Cycles and shared references.
const a: Node2 = { id: 1, next: null, twin: null }, b: Node2 = { id: 2, next: a, twin: a };
a.next = b;
const ring = structuredClone(a);
check("cycle", ring.next !== null && ring.next.next === ring && ring.next.twin === ring && ring !== a && ring.next.id === 2);
const shared = [1.5, 2], pair = structuredClone({ left: shared, right: shared });
pair.left.push(3);
check("shared", pair.left === pair.right && shared.length === 2 && pair.right.length === 3);
let long: Node2 | null = null;
for (let i = 0; i < 500; i++) long = { id: i, next: long, twin: null };
let far: Node2 | null = structuredClone(long), sum = 0;
while (far !== null) { sum += far.id; far = far.next; }
console.log(`${sum}`);

// Primitives, tuples, records, absent values.
console.log(`${structuredClone(1.25)} ${structuredClone("é")} ${structuredClone(true)} ${structuredClone(null)} ${structuredClone(undefined)} ${Object.is(structuredClone(-0), -0)} ${Number.isNaN(structuredClone(NaN))}`);
const tuple: [string, number, (boolean | undefined)[]] = ["a", 1e300, [true, undefined]];
const [first, second, third] = structuredClone(tuple);
console.log(`${first} ${second} ${third.length} ${third[0]} ${third[1]}`);
const record: Record<string, number[]> = { a: [1], "b-c": [2, 3], d: [4] };
record["later"] = [5];
const other = structuredClone(record);
other["new"] = [6];
other["b-c"]!.push(9);
console.log(`${JSON.stringify(record)} ${JSON.stringify(other)} ${Object.keys(structuredClone({})).length} ${JSON.stringify(structuredClone([] as number[]))}`);

// Map, Set and Date: strings, numbers and objects as keys, few and many, after deletes.
const map = new Map<string, { n: number }>([["one", { n: 1 }], ["two", { n: 2 }]]);
const mapCopy = structuredClone(map);
mapCopy.get("one")!.n = 7;
mapCopy.set("three", { n: 3 });
mapCopy.delete("two");
console.log(`${map.size} ${map.get("one")!.n} ${mapCopy.size} ${mapCopy.get("one")!.n} ${mapCopy.has("two")} ${[...mapCopy.keys()].join()}`);
for (const count of [3, 200]) {
  const keys = Array.from({ length: count }, (_, id) => ({ id }));
  const byObject = new Map<{ id: number }, number>(keys.map((key) => [key, key.id * 2] as [{ id: number }, number])), set = new Set<{ id: number }>(keys);
  byObject.delete(keys[1]!);
  set.delete(keys[0]!);
  const cloned = structuredClone({ keys, byObject, set });
  check(`object keys ${count}`, cloned.keys.every((key, at) => cloned.byObject.get(key) === (at === 1 ? undefined : at * 2) && cloned.set.has(key) === (at !== 0) && !byObject.has(key)));
  check(`old keys ${count}`, keys.every((key) => !cloned.byObject.has(key)) && cloned.byObject.size === count - 1 && cloned.set.size === count - 1);
  cloned.byObject.set(cloned.keys[1]!, -1);
  cloned.set.add(cloned.keys[0]!);
  check(`written ${count}`, cloned.byObject.get(cloned.keys[1]!) === -1 && cloned.set.size === count && [...cloned.set].at(-1) === cloned.keys[0] && [...cloned.byObject.values()].at(-1) === -1);
}
const numbers = new Set<number>(Array.from({ length: 50 }, (_, i) => i / 4)), numbersCopy = structuredClone(numbers);
check("numbers", [...numbers].every((n) => numbersCopy.has(n)) && !numbersCopy.has(99));
const date = new Date(86400000), dateCopy = structuredClone(date);
dateCopy.setUTCFullYear(2000);
console.log(`${date.toISOString()} ${dateCopy.toISOString()} ${dateCopy instanceof Date} ${Number.isNaN(structuredClone(new Date(NaN)).getTime())}`);

// A frozen object gives a copy that changes; what hides a function is refused when it runs.
const thawed = structuredClone(Object.freeze({ n: 1, list: Object.freeze([1]) as number[] })) as { n: number; list: number[] };
thawed.n = 2;
thawed.list.push(2);
console.log(`${thawed.n} ${thawed.list.join()}`);
const hidden: unknown = { run: () => 1 };
try { structuredClone(hidden); console.log("copied"); } catch (e) { console.log(`refused ${e instanceof Error}`); }
const plain: unknown = { list: [1, { deep: "x" }] };
console.log(JSON.stringify(structuredClone(plain)));
