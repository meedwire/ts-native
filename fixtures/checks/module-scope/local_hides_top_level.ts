import "native:string";
import { console } from "native:console";
import { Date } from "native:date";
import { foreign } from "native:ffi";
import type { i32 } from "native:ffi";
import { JSON } from "native:json";
import { mem } from "native:mem";
import { Set } from "native:set";
import { later, rulesOf, scopes } from "./local_hides_top_level_rules";

const selector = foreign.lib("c").fn<(n: i32) => i32>("abs");
const table = { a: 1, b: 2 };
const n = 3;

class Own {
  value = 7;
  readI32(at: number, off: number): number { return at * 100 + off + this.value; }
  log(text: string): string { return "own " + text; }
  lib(name: string): string { return "lib-" + name; }
  now(): number { return 42; }
  stringify(value: number): string { return "s" + String(value); }
}

function same(what: string, got: string, want: string): void {
  if (got !== want) throw new Error(`LOCAL_HIDES ${what}: ${got}, not ${want}`);
}

// The names of what the compiler knows, as parameters and locals.
const viaConsole = (console: Own): string => console.log("hi");
const viaForeign = (foreign: Own): string => foreign.lib("x");
const viaDate = (Date: Own): number => Date.now();
const viaJson = (JSON: Own): string => JSON.stringify(1);
const viaSet = (Set: typeof Own): number => new Set().value;
function viaMem(): number { const mem = new Own(); return mem.readI32(1, 2); }
function real(): number { { const selector = "hidden"; if ([selector].length !== 1) return 0; } return selector(-4) + selector(-1); }

// The names of what the program itself has at the top.
function fields(table: { b: string; a: string }): string { return table.a + table.b; }
function defaults(n = 5, m = n + 1): number { return n + m; }
function parts({ n, k = n }: { n: number; k?: number }): number { return n * 10 + k; }
function inner(): number { const walk = (n: number): number => (n === 0 ? 0 : 1 + walk(n - 1)); return walk(4); }
function walk(n: number): number { return n * 2; }
function keys(o: { a: number; b: number }): string { let table: string; let out = ""; for (table in o) out += table; return out; }

same("rules", rulesOf(["a", "", "b"]), "a,b");
same("scopes", scopes("x"), "x p q01zno4");
same("console", viaConsole(new Own()), "own hi");
same("foreign", viaForeign(new Own()), "lib-x");
same("Date", String(viaDate(new Own())) + String(Date.now() > 50), "42true");
same("JSON", viaJson(new Own()) + JSON.stringify([1]), "s1[1]");
const numbers = new Set<number>();
numbers.add(viaSet(Own));
same("Set", String(numbers.has(7)), "true");
same("mem", String(viaMem()) + String(mem.wordBytes() > 0), "109true");
same("native function", String(real()), "5");
same("fields", fields({ b: "y", a: "x" }) + String(table.a + table.b), "xy3");
same("defaults", `${String(defaults())} ${String(defaults(1))} ${String(n)}`, "11 3 3");
same("parts", String(parts({ n: 2 })), "22");
same("recursion", `${String(inner())} ${String(walk(9))}`, "4 18");
same("for in", keys({ a: 1, b: 2 }), "ab");
later("l").then((text) => {
  same("async", text, "l/l");
  console.log("LOCAL_HIDES_TOP_LEVEL_PASS");
});
