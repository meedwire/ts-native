// native:map's Map reached through its type, not a `new Map()` in sight: a
// parameter, a class field, a function's result, an optional narrowed, and
// forEach over a parameter. `.set` on a parameter was "attempted to call
// non-function" and the entry was lost. Checked against Node.
import { console } from "native:console";
import { Map } from "native:map";
import "native:string";

function record(into: Map<string, number>, key: string, value: number): number {
  into.set(key, value);
  return into.size;
}

class Registry {
  entries: Map<string, number>;
  constructor() {
    this.entries = new Map<string, number>();
  }
  add(key: string): void {
    this.entries.set(key, this.entries.size + 1);
  }
}

function make(): Map<string, number> {
  const fresh = new Map<string, number>();
  fresh.set("made", 1);
  return fresh;
}

function describe(map: Map<string, number>): string {
  const parts: string[] = [];
  map.forEach((value, key) => { parts.push(key + "=" + value); });
  return parts.join(",");
}

const shared = new Map<string, number>();
console.log(record(shared, "a", 1), record(shared, "b", 2), shared.get("b"), shared.has("a"));
const registry = new Registry();
registry.add("x");
registry.add("y");
console.log(registry.entries.get("y"), registry.entries.size, make().get("made"), make().size);
let maybe: Map<string, number> | undefined;
maybe = make();
if (maybe !== undefined) {
  maybe.set("more", 2);
  console.log(maybe.size, maybe.delete("made"), maybe.size);
}
console.log(describe(shared));
