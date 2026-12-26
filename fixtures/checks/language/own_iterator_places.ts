// Where a type may declare `[Symbol.iterator]`: a field, a static, a base, `super`, a tree; and what the loop body does with it.
import { console } from "native:console";
import { JSON } from "native:json";
class Field { [Symbol.iterator] = (): Iterator<number> => { let at = 0; return { next: () => at < 2 ? { value: at++, done: false } : { value: undefined, done: true } }; }; }
class Stat { static [Symbol.iterator](): Iterator<string> { let at = 0; return { next: () => at++ < 1 ? { value: "s", done: false } : { value: undefined, done: true } }; } }
class Base { constructor(protected readonly n: number) {} [Symbol.iterator](): Iterator<number> { let at = 0; return { next: () => at < this.n ? { value: at++, done: false } : { value: undefined, done: true } }; } }
class Twice extends Base { override [Symbol.iterator](): Iterator<number> { const inner = super[Symbol.iterator](); return { next: () => { const step = inner.next(); return step.done === true ? step : { value: step.value * 2, done: false }; } }; } }
class Tree { constructor(readonly value: number, readonly kids: Tree[] = []) {}
  [Symbol.iterator](): Iterator<number> { const all: number[] = [this.value]; for (const kid of this.kids) for (const v of kid) all.push(v); let at = 0; return { next: () => at < all.length ? { value: all[at++] ?? 0, done: false } : { value: undefined, done: true } }; } }
console.log(JSON.stringify([[...new Field()], [...Stat], [...new Twice(3)], [...new Tree(1, [new Tree(2, [new Tree(3)]), new Tree(4)])]]));
const xs: Base = new Twice(3);
for (const x of xs) { if (x === 2) continue; console.log(x); }
let shared: number;
for (shared of xs) if (shared > 1) break;
console.log(shared!);
const bytes = new Uint8Array(new Base(4));
console.log(bytes.length, bytes[3]);
function inner(): number { for (const a of new Base(3)) for (const b of new Twice(3)) if (a + b === 5) return a * 10 + b; return -1; }
console.log(inner());
for (const x of new Base(2)) { try { throw new Error(`e${x}`); } catch (error) { console.log(error instanceof Error ? error.message : ""); } finally { console.log("f"); } }
const fns: Array<() => number> = [];
for (let x of new Base(3)) { x += 10; fns.push(() => x); }
console.log(JSON.stringify(fns.map((f) => f())));
