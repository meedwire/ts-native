import { console } from "native:console";
import "native:string";
import { Map } from "native:map";
import { Set } from "native:set";
const byName = new Map<string, number>();
const seen = new Set<number>();
let total = 0;
for (let i = 0; i < 300000; i++) {
  const name = `item-${i % 5000}`;
  byName.set(name, (byName.get(name) ?? 0) + i % 11);
  seen.add(i % 70001);
}
for (const [name, value] of byName) total = (total + name.length * value) % 1000003;
console.log(`${total} ${byName.size} ${seen.size}`);
