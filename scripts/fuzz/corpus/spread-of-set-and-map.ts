// `...` of a Set and of the keys and values of a Map. Found in the probe of 2026-12-25; the lists held addresses, or nothing.
import { console } from "native:console";
import { Map } from "native:map";
import { Set } from "native:set";
console.log("program spread-of-set-and-map");
const set = new Set<number>([3, 1, 2.5]), map = new Map<string, number>();
map.set("a", 1); map.set("b", 2);
function most(...list: number[]): number { let out = -1; for (const one of list) if (one > out) out = one; return out; }
console.log("set " + [...set].join(","));
console.log("keys " + [...map.keys()].join(","));
console.log("values " + [...map.values(), 9].join(","));
console.log("call " + String(most(...set)));
console.log("from " + Array.from(set).join(","));
