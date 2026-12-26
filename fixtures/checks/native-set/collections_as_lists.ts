import { console } from "native:console";
import { Map, type NativeMapEntry } from "native:map";
import { Set } from "native:set";

// A Map, a Set and their iterators where a list is taken from them: a spread, an array pattern, Array.from.
const letters = new Set<string>(["a", "b"]);
const counts = new Map<string, number>([["k", 1.5], ["q", 2]]);
console.log("spread", [...letters].join(","), ["0", ...letters, "9"].join(","));
console.log("keys", [...counts.keys()].join(","), "values", Array.from(counts.values()).join(","));
console.log("from", Array.from(letters).length, Array.from(letters, (letter: string) => letter + "!").join(","));

function count(...items: string[]): string { return items.length + ":" + items.join(","); }
console.log("call", count(...letters), count("z", ...counts.keys()), Math.max(...counts.values()));

const entries: NativeMapEntry<string, number>[] = [...counts];
console.log("entries", entries.map((entry) => entry[0] + "=" + entry[1]).join(","));

const [first, second] = letters;
let last = "";
[, last] = letters;
console.log("pattern", first, second, last);

// What was deleted is not there, and the rest of an iterator is what is left of it.
letters.add("c");
letters.delete("a");
const walk = letters.values();
walk.next();
console.log("rest", [...walk].join(","), [...walk].length, [...new Set<string>()].length);

// The list is another one: it does not follow the set.
const copy = [...letters];
letters.clear();
console.log("copy", copy.join(","), letters.size);

function either(list: boolean): Set<string> | string[] { return list ? ["x", "y"] : new Set<string>(["s"]); }
console.log("either", [...either(true)].join(","), [...either(false)].join(","));

// A method of the one that a choice gives.
const empty = new Map<string, number>(), full = new Map<string, number>([["b", 7]]);
function yes(): boolean { return full.size > 0; }
function none(): Map<string, number> | null { return yes() ? null : empty; }
const lone = new Set<string>(["b"]);
console.log("choice", (yes() ? full : empty).get("b"), (none() ?? full).has("b"), (yes() ? full : empty).size, (yes() ? lone : letters).has("b"));
(yes() ? empty : full).set("n", 1);
console.log("set through a choice", empty.size, full.size);
