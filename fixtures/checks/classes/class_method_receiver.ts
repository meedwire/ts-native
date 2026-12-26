// A method that takes nothing but `this` from its environment gets the receiver itself; the others keep their record.
import { console } from "native:console";

class Counter {
  n = 0;
  step: number;
  constructor(step: number) { this.step = step; }
  tick(): number { this.n += this.step; return this.n; }
  twice(): number { this.tick(); return this.tick(); }
  add(a: number, b = 10, ...rest: number[]): string { return `${this.step}:${a}:${b}:${rest.length}`; }
  get value(): number { return this.n * 2; }
  set value(v: number) { this.n = v / 2; }
  later(): () => number { return () => this.n + this.step; }
  static made = 0;
  static make(step: number): Counter { this.made++; return new Counter(step); }
  self(): Counter { return this; }
  fail(): void { throw new Error(`step ${this.step}`); }
  depth(k: number): number { return k === 0 ? this.step : this.depth(k - 1) + 1; }
}

class Double extends Counter {
  label = "double";
  tick(): number { return super.tick() * 100; }
  name(): string { return `${this.label}${this.step}`; }
}

class Bare { list: number[] = []; push(v: number): Bare { this.list.push(v); return this; } }
class Holder extends Bare { constructor() { super(); this.push(7); } }
class Point { constructor(readonly x: number, readonly y = 5) {} sum(): number { return this.x + this.y; } }

function local(k: number): string {
  class Inner { v: number; constructor(v: number) { this.v = v + k; } get(): number { return this.v; } seen(): number { return this.v + k; } }
  const i = new Inner(1);
  return `${i.get()} ${i.seen()}`;
}

interface Named { name(): string }
const plain: Named = { name: () => "plain" };
const c = Counter.make(3), d = new Double(4);
const all: Counter[] = [c, d, Counter.make(1)];
let out = "";
for (let i = 0; i < 6; i++) out += `${all[i % 3].tick()} `;
console.log(out);
console.log(`${c.twice()} ${d.twice()} ${c.value} ${c.add(1)} ${c.add(1, 2, 3, 4)}`);
c.value = 50;
console.log(`${c.n} ${c.later()()} ${d.later()()} ${Counter.made} ${c.self() === c}`);
const names: Named[] = [d, plain];
console.log(names.map((x) => x.name()).join(" "));
const tick = c.tick, name = d.name;
console.log(`${tick.call(d)} ${name.call(d)} ${tick.apply(c, [])} ${c.tick.call(all[2])}`);
try { c.fail(); } catch (e) { console.log(e instanceof Error ? e.message : "?"); }
console.log(`${new Holder().push(8).push(9).list.join()} ${new Point(2).sum()} ${new Point(2, 3).sum()} ${local(20)} ${c.depth(50)}`);

// The receiver is the only thing that holds the object while its method allocates.
function churn(): number {
  let total = 0;
  for (let i = 0; i < 200_000; i++) {
    const b = new Bare();
    total += b.push(i).push(1).list.length;
    if (i % 1000 === 0) total += new Holder().push(i).list.length;
  }
  return total;
}
console.log(String(churn()));
