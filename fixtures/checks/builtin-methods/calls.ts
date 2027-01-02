// Uma chamada de método por um tipo que diz só parte do valor: o valor pode ser um Date, um Map, um Set, uma lista, um texto ou um número.
import { console } from "native:console";
import { Date } from "native:date";
import { Map } from "native:map";
import { Set } from "native:set";
import "native:string";
class Conta { getDate(): number { return 7; } has(k: string): boolean { return k === "z"; } }
function tenta(nome: string, f: () => string): void {
  try { console.log(nome + ": " + f()); } catch (e) { console.log(nome + ": ERRO " + (e instanceof Error ? e.message : "?")); }
}
const d = new Date(1000);
const m = new Map<string, number>(); m.set("a", 1);
const s = new Set<string>(); s.add("a");
const mGet = (x: { get(k: string): number | undefined }): string => String(x.get("a"));
const has = (x: { has(k: string): boolean }): string => String(x.has("a"));
const uniao = (x: Date | Conta): string => String(x.getDate());
const uniao2 = (x: Map<string, number> | Set<string>): string => String(x.has("a"));
const uniao3 = (x: string | number[]): string => String(x.length);
const idx = (x: string | string[]): string => String(x.indexOf("b"));
const txt = (x: { toString(): string }): string => x.toString();
const fix = (x: { toFixed(n: number): string }): string => x.toFixed(2);
const rx = (x: { test(s: string): boolean }): string => String(x.test("abc"));
const sub = (x: { slice(a: number, b: number): { readonly length: number } }): string => String(x.slice(0, 2).length);
const each = (x: { forEach(f: (v: string) => void): void }): string => { let r = ""; x.forEach((v) => { r += v; }); return r; };
const push = (x: { push(v: number): number }): string => String(x.push(4));
const opt = (x: { getTime?(): number }): string => String(x.getTime?.());
const iso = (x: { readonly quando: { toISOString(): string } }): string => x.quando.toISOString();
const vo = (x: { valueOf(): number }): string => String(x.valueOf());
const js = (x: { toJSON(): string | null }): string => String(x.toJSON());
const ks = (x: { keys(): Iterable<string> }): string => { let r = ""; for (const k of x.keys()) r += k; return r; };
tenta("map.get", () => mGet(m));
tenta("map.has", () => has(m));
tenta("set.has", () => has(s));
tenta("classe.has", () => has(new Conta()));
tenta("uniao date", () => uniao(d));
tenta("uniao classe", () => uniao(new Conta()));
tenta("uniao map|set", () => uniao2(m) + uniao2(s));
tenta("uniao length", () => uniao3("ab") + uniao3([1]));
tenta("uniao indexOf", () => idx("abc") + idx(["a", "b"]));
tenta("toString date", () => String(txt(d).length > 10));
tenta("toString lista", () => txt([1, 2]));
tenta("toString numero", () => txt(12));
tenta("toFixed", () => fix(1.5));
tenta("regexp.test", () => rx(/b/));
tenta("slice lista", () => sub([1, 2, 3]));
tenta("slice texto", () => sub("abc"));
tenta("slice bytes", () => sub(new Uint8Array(4)));
tenta("forEach lista", () => each(["x", "y"]));
tenta("forEach set", () => each(s));
tenta("push", () => push([1, 2, 3]));
tenta("opcional", () => opt(d) + opt({}));
tenta("campo", () => iso({ quando: d }));
tenta("valueOf", () => vo(d));
tenta("toJSON", () => js(d));
tenta("keys", () => ks(m));
