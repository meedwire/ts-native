// `await` in the body of a `for...of` over a Set, or over the keys or values of a Map. Found by seed 6, 2026-12-25; the loop gave undefined and never ended.
import { console } from "native:console";
import { Map } from "native:map";
import { Set } from "native:set";
console.log("program await-in-loop-over-set");
async function over(set: Set<number>): Promise<void> { let turns = 0; for (const one of set) { await Promise.resolve(); console.log("set " + String(one)); if (++turns > 4) return; } }
async function values(set: Set<number>): Promise<void> { let turns = 0; for (const one of set.values()) { await Promise.resolve(); console.log("values " + String(one)); if (++turns > 4) return; } }
async function keys(map: Map<string, number>): Promise<void> { let turns = 0; for (const one of map.keys()) { await Promise.resolve(); console.log("keys " + one); if (++turns > 4) return; } }
async function main(): Promise<void> {
  await over(new Set<number>([1, 2.5]));
  await values(new Set<number>([3, 4]));
  const map = new Map<string, number>();
  map.set("a", 1); map.set("b", 2);
  await keys(map);
}
void main().then(() => { console.log("end"); }, () => { console.log("wrong"); });
