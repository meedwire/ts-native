import { console } from "native:console";
import "native:string";
import { Date } from "native:date";
import { Map } from "native:map";
import { Set } from "native:set";

// A value said by `T extends X`, by `X & { ... }` or by a union of texts has the methods of X.
type Tag = { readonly tag?: string };

function limit_a<T extends Map<string, number>>(m: T): string { m.set("z", 9); let out = ""; for (const [k, v] of m) out += k + v; return `${m.get("a")} ${m.size} ${out} ${[...m.keys()].join("")} ${m.has("a")} ${m instanceof Map}`; }
console.log(limit_a(new Map<string, number>([["a", 1]])));
function limit_b<T extends Set<string>>(m: T): string { m.add("z"); let out = ""; for (const v of m) out += v; let e = ""; m.forEach((v) => { e += v; }); return `${m.size} ${out} ${e} ${[...m].join("")} ${m.delete("z")}`; }
console.log(limit_b(new Set<string>(["a"])));
function limit_c<T extends string>(s: T): string { let out = ""; for (const ch of s) out += ch + "."; return `${s.length} ${s.charAt(0)} ${out} ${s.toUpperCase()} ${[...s].length} ${s.slice(1)} ${s + "x"} ${s.indexOf("b")}`; }
console.log(limit_c("ab🙂"));
function limit_d<T extends readonly number[]>(xs: T): string { let t = 0; for (const x of xs) t += x; return `${xs.length} ${xs[0]} ${t} ${xs.map((x) => x * 2).join("")} ${[...xs].length} ${xs.includes(2)} ${xs.slice(1).length}`; }
console.log(limit_d([1, 2, 3]));
function limit_e<T extends string | string[]>(v: T): string { let out = ""; for (const x of v) out += x + "."; return `${v.length} ${out}`; }
console.log(limit_e("ab"), limit_e(["cd", "ef"]));
function date<T extends Date>(d: T): string { return `${d.getTime()} ${d.toISOString()} ${d instanceof Date}`; }
console.log(date(new Date(0)));
function pattern<T extends RegExp>(r: T): string { return `${r.test("abc")} ${r.exec("abc")?.[0]} ${"abc".replace(r, "-")} ${r.source}`; }
console.log(pattern(/b/));
function amount<T extends number>(n: T): string { return `${n + 1} ${n.toFixed(2)} ${-n} ${n | 0} ${n.toString(2)}`; }
console.log(amount(2.5));
function both_a(m: Map<string, number> & Tag): string { let out = ""; for (const [k, v] of m) out += k + v; return `${m.get("a")} ${m.size} ${out} ${m.tag}`; }
console.log(both_a(new Map<string, number>([["a", 1]])));
function both_b(xs: number[] & Tag): string { let t = 0; for (const x of xs) t += x; xs.push(4); return `${xs.length} ${xs[0]} ${t} ${xs.map((x) => x * 2).join("")} ${xs.tag} ${xs.indexOf(2)}`; }
console.log(both_b([1, 2]));
function both_c(s: Set<number> & Tag): string { s.add(3); return `${s.size} ${[...s].join()} ${s.has(3)}`; }
console.log(both_c(new Set<number>([1])));
function text_a(k: "ab" | "cb"): string { return `${k.replace(/b/, "-")} ${k.split(/b/).length} ${k.match(/b/)?.[0]} ${k.search(/b/)} ${k.replaceAll(/b/g, "+")}`; }
console.log(text_a("ab"), text_a("cb"));
function text_b(k?: "ab" | "cb"): string { return `${k?.replace(/b/, "-")}`; }
console.log(text_b("ab"), text_b());
function text_c(k?: string): string { return `${k?.replace(/b/, "-")} ${k?.toUpperCase()}`; }
console.log(text_c("ab"), text_c());
function text_d(r?: RegExp | null): string { return "abc".replace(r ?? /a/, "-"); }
console.log(text_d(), text_d(/b/));
interface Row { when?: Date; at: Date | null }
function later(a: Date | undefined, b: Date | null): string { return `${a !== undefined && b !== null && a > b} ${(a ?? new Date(3)).getTime()} ${a?.getTime() ?? "none"} ${b === null ? "null" : b.toISOString()}`; }
const r: Row = { when: new Date(7), at: null }, q: Row = { at: new Date(9) };
console.log(later(r.when, r.at), later(q.when, q.at), later(r.when, q.at));
console.log(`${q.when} ${r.at}`, `${r.when?.toISOString()} ${q.when?.toISOString()} ${q.at?.getUTCSeconds()}`);
function same<T extends Date>(a: T, b: T): string { return `${a < b} ${+a} ${b.valueOf() - a.valueOf()}`; }
console.log(same(new Date(1), new Date(5)));
const list: (Date | undefined)[] = [new Date(4), undefined];
console.log(list.map((d) => d?.getTime() ?? -1).join());
// What the refusal of `v[0]` on a value of more than one kind says to write (`mixed_index.ts`).
function first(v: number[] | Uint8Array): number | undefined {
  if (v instanceof Uint8Array) return v[0];
  else return v[0];
}
function letter(v: string | string[]): string | undefined {
  if (Array.isArray(v)) return v[0];
  else return v.charAt(0);
}
function kind(v: string | string[]): string | undefined { return typeof v === "string" ? v.charAt(0) : v[0]; }
class Box<T extends Uint8Array | number[]> {
  constructor(readonly list: T) {}
  at(): number | undefined { const list: Uint8Array | number[] = this.list; return list instanceof Uint8Array ? list[1] : list[1]; }
  direct(): number | undefined { if (this.list instanceof Uint8Array) return this.list[1]; return Array.isArray(this.list) ? this.list[1] : undefined; }
}
const bytes = new Box(new Uint8Array([5, 6])), numbers = new Box([7, 8]);
console.log(first([1]), first(new Uint8Array([2])), letter("ab"), letter(["cd"]), kind("ab"), kind(["cd"]), bytes.at(), numbers.at(), bytes.direct(), numbers.direct());
