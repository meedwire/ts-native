// `instanceof` of Map, Set, Date and Promise, which their runtimes know, and `error.toString()` (KNOWN_ISSUES §445).
import { console } from "native:console";
import "native:string";
import { Date } from "native:date";
import { Map } from "native:map"; import { Set } from "native:set";
type Any = string | number | null | Map<string, number> | Set<number> | number[] | { size: number };
function what(v: Any): string {
  if (v instanceof Map) return `mapa ${v.size} ${v.get("a") ?? -1}`;
  if (v instanceof Set) return `conjunto ${v.size} ${v.has(3)}`;
  return typeof v === "object" ? "outro" : typeof v;
}
const all: Any[] = [new Map<string, number>([["a", 1]]), new Set<number>([3, 4]), "x", 1, null, [1], { size: 9 }];
for (const one of all) console.log(what(one));
const unsure: unknown = all[1]; console.log(unsure instanceof Set, unsure instanceof Map, !(unsure instanceof Map));
class Refused extends Error { override name = "Refused"; readonly code: number; constructor(code: number) { super(`código ${code}`); this.code = code; } }
class Own extends Error { override toString(): string { return "meu: " + this.message; } }
const e = new Error("ops"), t = new TypeError("tipo"), empty = new Error("");
console.log(e.toString(), "|", t.toString(), "|", empty.toString(), "|", new Refused(3).toString(), "|", new Own("x").toString());
try { throw new RangeError("fora"); } catch (error) { if (error instanceof Error) console.log(error.toString().length, error.toString()); }
function show<E extends Error>(one: E): string { return one.toString(); } console.log(show(t));
function when(value: Date | string): string { return value instanceof Date ? value.toISOString() : value; }
console.log(when(new Date(0)), when("nunca"));
function waits(value: Promise<number> | number): boolean { return value instanceof Promise; }
console.log(waits(Promise.resolve(1)), waits(2));
