// `Iterable<T>` where a list and a value with its own iterator both enter.
import { console } from "native:console";
import { JSON } from "native:json";
import { Map } from "native:map";
import { Set } from "native:set";
import "native:string";
function show(label: string, value: unknown): void { console.log(`${label}: ${JSON.stringify(value)}`); }
class Linked<T> implements Iterable<T> {
  private readonly items: T[] = [];
  add(value: T): this { this.items.push(value); return this; }
  [Symbol.iterator](): Iterator<T> { let at = 0; const { items } = this; return { next: () => at < items.length ? { value: items[at++]!, done: false } : { value: undefined, done: true } }; }
}
interface Seq<T> extends Iterable<T> { readonly name: string }
class Named implements Seq<number> {
  constructor(readonly name: string) {}
  [Symbol.iterator](): Iterator<number> { let at = 0; return { next: () => at < 3 ? { value: at++, done: false } : { value: undefined, done: true } }; }
}
function total(values: Iterable<number>): number { let sum = 0; for (const value of values) { if (value === 99) break; sum += value; } return sum; }
function list<T>(values: Iterable<T>): T[] { return [...values]; }
function head<T>(values: Iterable<T>): T | undefined { const [first] = values; return first; }
function first<S extends Iterable<string>>(values: S): string { for (const value of values) return value; return "none"; }
function named(seq: Seq<number>): string { const got: number[] = []; for (const n of seq) got.push(n); return `${seq.name} ${got.join()}`; }
const linked = new Linked<number>().add(1).add(2).add(99).add(5), words = new Linked<string>().add("a").add("b");
show("total", [total([1, 2, 3]), total(linked), total(new Set<number>([4, 5]).size > 1 ? [4, 5] : linked)]);
show("list", [list([1, 2]), list(linked), list(words)]);
show("head", [head(["x"]), head(words), head<number>([]) ?? "none"]);
show("first", [first(["z"]), first(words), first([])]);
show("named", named(new Named("n")));
const either: number[] | Linked<number> = linked.add(7) === linked ? linked : [1];
const sources: Array<number[] | Linked<number>> = [either, [8, 9]];
for (const source of sources) { let sum = 0; for (const n of source) sum += n; show("either", [sum, ...source]); }
let left = 0, right = 0;
[left, right] = linked;
show("assigned", [left, right]);
show("set and map", [[...new Set<string>([...words])], [...new Map<string, number>([...new Linked<[string, number]>().add(["k", 1]).add(["m", 2])]).keys()]]);
show("object", Object.fromEntries(new Linked<[string, number]>().add(["k", 1])));
const maybe: Linked<string> | undefined = words;
for (const word of maybe ?? []) show("maybe", word);
for (const [key, value] of new Linked<[string, number]>().add(["k", 1])) show("pair", { key, value });
const walk = words[Symbol.iterator]();
show("by hand", [walk.next().value, walk.next().value, walk.next().done]);
async function all(): Promise<void> { show("promises", await Promise.all(new Linked<Promise<number>>().add(Promise.resolve(3)))); }
void all();
