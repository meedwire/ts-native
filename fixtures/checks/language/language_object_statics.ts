// Object.keys/values/entries/assign/hasOwn and for...in walk the OWN
// enumerable keys at run time, in ECMAScript order (array indices ascending,
// then insertion order): a class instance lists its fields, not its methods;
// a parameter's keys are its argument's, not those of one call site's shape;
// a key added later is listed; for...in over null does not run. Compared with Node.
import { console } from "native:console";
class P { x = 1; y = "a"; m(): number { return this.x; } }
function keysOf(value: object): string {
  const out: string[] = [];
  for (const key in value) out.push(key);
  return out.join(",");
}
const o: Record<string, unknown> = { b: 1, a: 2, f: (): number => 1 };
o["c"] = 3;
const n: Record<string, number> = { z: 1, "2": 2, "1": 3, "01": 4 };
console.log(keysOf(new P()) + " | " + keysOf([5, 6]) + " | " + keysOf(o) + " | " + keysOf(n));
console.log(Object.keys(new P()).join(",") + " | " + Object.keys(o).join(",") + " | " + Object.keys(n).join(",") + " | " + Object.keys("ab").join(","));
console.log(Object.values(n).join(",") + " | " + Object.entries({ p: 1, q: "w" }).map((e: [string, unknown]): string => e[0] + "=" + String(e[1])).join("&"));
const target: Record<string, unknown> = { a: 1 };
const merged = Object.assign(target, { b: 2 }, null, { a: 3, c: 4 });
console.log(String(merged === target) + " " + Object.keys(target).join(",") + " " + String(target["a"]) + " " + String(target["c"]));
console.log(String(Object.hasOwn(o, "c")) + String(Object.hasOwn(o, "zz")) + String(Object.hasOwn(new P(), "m")) + String(Object.hasOwn(new P(), "x")));
let k = "";
let count = 0;
for (k in { u: 1, v: 2 }) count++;
function maybe(): Record<string, number> | null { return null; }
const nothing = maybe();
for (const key in nothing) count += 100;
console.log(k + " " + count);
let threw = "no";
try { Object.keys(maybe()!); } catch (error) { threw = String(error); }
console.log(threw);
const built: Record<string, number> = Object.fromEntries([["p", 1], ["q", 2]]);
console.log(Object.keys(built).join(",") + " " + String(built["q"]));
const bare = { __proto__: null, only: 1 };
console.log(Object.keys(bare).join(",") + " " + String(Object.hasOwn(bare, "__proto__")));
