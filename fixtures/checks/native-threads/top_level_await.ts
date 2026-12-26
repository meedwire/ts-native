// A module with an `await` outside of a function, and a task that uses its classes and constants (KNOWN_ISSUES 471).
import { console } from "native:console";
import { background, parallel } from "native:threads";

class Count {
  static readonly step = 2;
  n = 1;
  add(): this { this.n += Count.step; return this; }
}
class Twice extends Count {
  get both(): number { return this.n * 2; }
  override add(): this { return super.add(); }
}
const TABLE: readonly number[] = [1, 2, 3];
const NAMES = { a: 1, inner: { b: [4, 5] } } as const;
const scale = (n: number): number => n * TABLE.length + NAMES.inner.b[1];
const work = (turns: number): number => { const count = new Twice(); for (let i = 0; i < turns; i++) count.add(); return scale(count.both); };

console.log("task", await background(() => work(3)));
console.log("same", work(3));
console.log("many", (await parallel([1, 2, 3], (turns) => work(turns))).join(" "));
class Refused extends RangeError { override name = "Refused"; }
const checked = (n: number): number => { if (n > 2) throw new Refused(`no ${n}`); return n; };
try { await background(() => checked(3)); } catch (error) { console.log(error instanceof Error ? `${error.name}: ${error.message}` : "?"); }
const LATER = [await background(() => work(1))];
console.log("later", LATER[0]);
console.log("THREADS_TOP_LEVEL_AWAIT_DONE");
