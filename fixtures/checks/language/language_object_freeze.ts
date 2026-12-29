import { console } from "native:console";
import { JSON } from "native:json";
let log = "";
function note(name: string): number { log += name + ";"; return 7; }
function tried(name: string, run: () => void): void {
  log = "";
  try { run(); console.log(`${name}: ok ${log}`); } catch (e) { console.log(`${name}: ${e instanceof TypeError ? "TypeError" : "outro"} ${log}`); }
}
interface Item { n: number; t: string; more?: number; list: number[]; inner: { v: number } }
const make = (): Item => ({ n: 1, t: "a", list: [3, 1, 2], inner: { v: 1 } });
const live = make(), cold = make();
const same = Object.freeze(cold);
console.log(`${same === cold} ${JSON.stringify(same)}`);
const both: [string, Item][] = [["livre", live], ["frio", cold]];
let calls = 0;
function pick(o: Item): Item { calls++; note("alvo"); return o; }
for (const [name, o] of both) {
  tried(`${name} n =`, () => { o.n = 5; });
  tried(`${name} n = f()`, () => { o.n = note("valor"); });
  tried(`${name} n +=`, () => { o.n += 2; });
  tried(`${name} n += f()`, () => { o.n += note("valor"); });
  tried(`${name} n++`, () => { o.n++; });
  tried(`${name} --n`, () => { --o.n; });
  tried(`${name} more =`, () => { o.more = 1; });
  tried(`${name} more ??=`, () => { o.more ??= note("valor"); });
  tried(`${name} n &&=`, () => { o.n &&= note("valor"); });
  tried(`${name} n ||=`, () => { o.n ||= note("valor"); });
  tried(`${name} [k] =`, () => { const k: "n" | "more" = calls >= 0 ? "n" : "more"; o[k] = 9; });
  tried(`${name} pick().n =`, () => { pick(o).n = note("valor"); });
  tried(`${name} pick().n++`, () => { pick(o).n++; });
  tried(`${name} delete`, () => { delete o.more; });
  tried(`${name} delete de novo`, () => { delete o.more; });
  tried(`${name} padrao`, () => { [o.n, o.t] = [3, "z"]; });
  tried(`${name} padrao de objeto`, () => { ({ n: o.n } = { n: 4 }); });
  tried(`${name} for of`, () => { for (o.n of [1, 2]) note("volta"); });
  tried(`${name} assign`, () => { Object.assign(o, { n: 8 }); });
  tried(`${name} assign vazio`, () => { Object.assign(o, {}); });
  tried(`${name} dentro`, () => { o.inner.v++; o.list.push(4); o.list[0] = 0; });
  console.log(`${name} ${JSON.stringify(o)} ${calls}`);
}
// Lists
const open = [3, 1, 2], shut = Object.freeze([3, 1, 2]) as number[], none = Object.freeze([] as number[]) as number[], one = Object.freeze([1]) as number[];
for (const [name, xs] of [["aberta", open], ["fechada", shut], ["vazia", none], ["de um", one]] as [string, number[]][]) {
  tried(`${name} [0] =`, () => { xs[0] = 5; });
  tried(`${name} push`, () => { xs.push(1); });
  tried(`${name} push f()`, () => { xs.push(note("a"), note("b")); });
  tried(`${name} push ...`, () => { xs.push(...[1, 2]); });
  tried(`${name} pop`, () => { xs.pop(); });
  tried(`${name} shift`, () => { xs.shift(); });
  tried(`${name} unshift`, () => { xs.unshift(4); });
  tried(`${name} splice`, () => { xs.splice(0, 1); });
  tried(`${name} sort`, () => { xs.sort((a, b) => a - b); });
  tried(`${name} reverse`, () => { xs.reverse(); });
  tried(`${name} fill`, () => { xs.fill(2); });
  tried(`${name} copyWithin`, () => { xs.copyWithin(0, 1); });
  tried(`${name} length`, () => { xs.length = 0; });
  tried(`${name} leitura`, () => { note(xs.map((x) => x + 1).concat([1]).slice().toSorted().join()); });
  console.log(`${name} ${xs.join()} ${xs.length}`);
}
// Classes
class Base { a = 1; #hidden = 1; constructor(freeze: boolean) { if (freeze) Object.freeze(this); } bump(): number { return ++this.#hidden; } set twice(n: number) { this.a = n * 2; } get twice(): number { return this.a; } }
class Kid extends Base { b = note("campo"); }
class Plain extends Base { say(): string { return "oi"; } }
tried("classe livre", () => { const k = new Kid(false); k.a = 2; note(`${k.b}${k.bump()}`); });
tried("classe fria", () => { const k = new Kid(true); note(`${k.b}`); });
tried("privado", () => { const p = new Plain(true); note(`${p.bump()}${p.say()}`); });
tried("setter", () => { const p = new Plain(true); p.twice = 4; });
// Constants, primitives, Map inside, errors, copies
const CONFIG = Object.freeze({ port: 80, names: Object.freeze(["a", "b"]) });
console.log(`${CONFIG.port} ${CONFIG.names.join()} ${Object.freeze(5)} ${Object.freeze("x")} ${Object.freeze(null)}`);
const still = Object.freeze(new Plain(false));
console.log(`${still.say()} ${still.bump()} ${still.twice} ${still.a}`);
const wrong: Error = Object.freeze(new Error("x"));
tried("erro", () => { wrong.message = "y"; });
const copy = { ...cold }; copy.n = 77;
const clone = [...shut]; clone.push(9);
console.log(`${copy.n} ${cold.n} ${clone.join()} ${Object.freeze(cold) === cold}`);
const names: Record<string, number> = Object.freeze({ a: 1 }) as Record<string, number>;
tried("chave nova", () => { names["b"] = 2; });
tried("chave que existe", () => { names["a"] = 2; });
const loose: { a?: number; b?: number } = Object.freeze({ a: 1 });
tried("apaga outra", () => { delete loose.b; });
tried("apaga", () => { delete loose.a; });
console.log(`${JSON.stringify(names)} ${JSON.stringify(loose)}`);
async function later(o: { n: number }): Promise<void> { try { o.n = await Promise.resolve(note("espera")); console.log(`async ${o.n}`); } catch (e) { console.log(`async ${e instanceof TypeError}`); } }
await later({ n: 1 }); await later(Object.freeze({ n: 1 }) as { n: number });
let turns = 0;
for (let i = 0; i < 200000; i++) { const o = i % 2 === 0 ? { n: i } : Object.freeze({ n: i }); if (o.n === i) turns++; }
console.log(`${turns} ${cold.n} ${shut.join()} ${JSON.stringify(CONFIG)}`);
// A copy of a frozen object is open, also when only a type parameter says what it is.
function copied<T extends { n: number }>(from: T): T { return { ...from }; }
const open1 = copied(Object.freeze({ n: 1, m: 2 }) as { n: number; m: number }); open1.n = 5;
console.log(`copia ${JSON.stringify(open1)} ${JSON.stringify(copied(open1))}`);
