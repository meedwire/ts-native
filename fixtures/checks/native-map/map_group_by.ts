// `Map.groupBy` (KNOWN_ISSUES §679): keys of any type, in the order in which they came, over any list of the language.
import { console } from "native:console";
import "native:string";
import { Map } from "native:map";
import { Set } from "native:set";

interface Order { id: number; table: string; paid: boolean }
const orders: Order[] = [{ id: 1, table: "m2", paid: true }, { id: 2, table: "m1", paid: false }, { id: 3, table: "m2", paid: false }, { id: 4, table: "m1", paid: true }];

const byTable = Map.groupBy(orders, (one) => one.table);
console.log([...byTable].map(([table, all]) => `${table}:${all.map((one) => one.id).join("+")}`).join(" "), byTable.size, byTable.get("m9") === undefined);
const byPaid = Map.groupBy(orders, (one) => one.paid);
console.log(byPaid.get(true)?.length, byPaid.get(false)?.[1]?.id, byPaid instanceof Map);

// The key is compared as in a Map: an object by itself, NaN equal to NaN, and -0 kept as 0.
const small = { name: "small" }, big = { name: "big" };
const bySize = Map.groupBy([1, 50, 2, 70], (n) => n < 10 ? small : big);
console.log(bySize.get(small)?.join(), bySize.get(big)?.join(), bySize.get({ name: "small" }) === undefined);
const odd = Map.groupBy([1, 2, 3, 4, 5], (n) => n < 3 ? NaN : n === 3 ? -0 : 0);
console.log(odd.size, odd.get(NaN)?.join(), odd.get(0)?.join(), [...odd.keys()].map((key) => Object.is(key, -0)).join());
const open = Map.groupBy([1, 2, 3], (n) => n === 1 ? null : n === 2 ? undefined : "x");
console.log(open.size, open.get(null)?.join(), open.get(undefined)?.join());

console.log([...Map.groupBy("banana", (letter, at) => at < 3 ? `${letter}<` : letter)].map(([key, all]) => `${key}${all.length}`).join(" "));
console.log([...Map.groupBy(new Set<number>([3, 4, 5]), (_, at) => 1 - at % 2).entries()].map(([key, all]) => `${key}=${all.join("")}`).join());
function* count(to: number): Generator<number> {
  for (let i = 0; i < to; i++) yield i;
}
console.log(Map.groupBy(count(10), (n) => n % 3).get(0)?.join(), Map.groupBy([] as const satisfies readonly number[], () => 1).size);
console.log([...Map.groupBy(new Map<string, number>([["a", 1], ["b", 2]]).keys(), (_, at) => at > 0).values()].map((all) => all.join()).join("/"));

// What comes out is a Map like any other.
byTable.get("m1")?.push({ id: 9, table: "m1", paid: true });
byTable.delete("m2");
byTable.set("m7", []);
console.log([...byTable.keys()].join(), byTable.get("m1")?.length);
try {
  Map.groupBy([1, 2], (n) => { if (n === 2) throw new RangeError("two"); return n; });
} catch (error) {
  console.log(error instanceof RangeError ? error.message : "?");
}
const many = Map.groupBy(Array.from({ length: 20000 }, (_, i) => i), (n) => `k${n % 700}`);
let total = 0;
for (const [, all] of many) for (const n of all) total += n;
console.log(many.size, many.get("k699")?.length, total);
console.log("MAP_GROUP_BY_DONE");
