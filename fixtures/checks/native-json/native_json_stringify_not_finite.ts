import { console } from "native:console";
import { JSON } from "native:json";

class Reading { value = NaN; unit = "C"; }
const all = { a: 1, n: NaN, i: Infinity, m: -Infinity, z: -0, u: undefined, l: [NaN, 1, undefined] };
console.log(JSON.stringify(all));
console.log(JSON.stringify(all, null, 1));
console.log(JSON.stringify(NaN), JSON.stringify(new Reading()), JSON.stringify([{ v: 0 / 0 }, { v: 1 / 3 }]));
