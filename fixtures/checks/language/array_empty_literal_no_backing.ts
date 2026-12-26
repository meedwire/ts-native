import { console } from "native:console";
import "native:string";
import { JSON } from "native:json";

// `[]` nasce sem backing store (capacidade 0, dataPtr nulo): toda escrita cresce pelo teste de
// capacidade e toda leitura e limitada por size == 0. Comparado com o Node.

const e: number[] = [];
console.log("len", e.length, e.pop(), e.shift(), e.indexOf(1), e.includes(1), e.join(","), e.slice(0).length);
let it = 0;
for (const x of e) it += x + 1;
for (let i = 0; i < e.length; i++) it += 100;
console.log("iter", it, e.map((x) => x * 2).length, e.filter((x) => x > 0).length, e.reduce((a, b) => a + b, 7));
console.log("json", JSON.stringify(e), JSON.stringify({ a: [], b: [[]] }), JSON.stringify([[], [], []]));
console.log("concat", e.concat([1, 2]).length, [1, 2].concat(e).length, e.concat(e).length, [...e, 3, ...e].length);
console.log("slice", e.slice(0, 5).length, e.slice(-1).length, [...e].length);
e.reverse();
e.sort();
console.log("rs", e.length);

const p: number[] = [];
for (let i = 0; i < 20; i++) p.push(i * 3);
console.log("push", p.length, p[0], p[19], p.join("|"));

const w: number[] = [];
w[0] = 5;
console.log("w0", w.length, w[0]);
const w5: number[] = [];
w5[5] = 9;
console.log("w5", w5.length, w5[0], w5[5]);
const g: number[] = [];
for (let i = 0; i < 10; i++) g[g.length] = i;
console.log("grow", g.length, g.join(","));

const s: number[] = [];
s.splice(0, 0, 1, 2, 3);
console.log("splice-in", s.length, s.join(","));
const s2: number[] = [];
const removed = s2.splice(0, 5);
console.log("splice-none", s2.length, removed.length);
const u: number[] = [];
u.unshift(4);
u.unshift(3, 2);
console.log("unshift", u.length, u.join(","));
const l: number[] = [];
l.length = 3;
console.log("len=3", l.length, l[0] === undefined);
l.length = 0;
console.log("len=0", l.length);
l.push(1);
console.log("after", l.length, l[0]);
const f: number[] = [];
f.fill(1);
console.log("fill", f.length);

const nested: number[][] = [];
for (let i = 0; i < 3; i++) {
  const row: number[] = [];
  for (let j = 0; j <= i; j++) row.push(j);
  nested.push(row);
}
console.log("nested", JSON.stringify(nested), nested.length);

function makeCounter(): { add: (n: number) => void; size: () => number; all: () => number[] } {
  const list: number[] = [];
  return {
    add: (n: number) => { list.push(n); },
    size: () => list.length,
    all: () => list,
  };
}
const c = makeCounter();
console.log("closure0", c.size());
c.add(1); c.add(2); c.add(3); c.add(4); c.add(5);
console.log("closure5", c.size(), c.all().join(","));

const strs: string[] = [];
strs.push("a");
strs.push("b");
console.log("strs", strs.length, strs.join("+"), Array.isArray(strs), Array.isArray(e));

const holder = { items: [] as number[] };
holder.items.push(1);
holder.items.push(2);
console.log("holder", holder.items.length, JSON.stringify(holder));
const many: number[][] = [];
for (let i = 0; i < 200; i++) many.push([]);
let total = 0;
for (let i = 0; i < many.length; i++) { many[i]!.push(i); total += many[i]!.length; }
console.log("many", many.length, total);
