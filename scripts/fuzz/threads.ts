/**
 * A random program of `native:threads`: pure functions over numbers, texts, lists and objects, given to `parallel`, `background` and
 * `worker`, with what each answers printed in the order it was asked. Nothing printed depends on which thread was first: at most one task
 * of a group fails, and a worker takes its messages in order.
 */
type Gives = "number" | "string" | "Item" | "number[]" | "string[]" | "Item | null";
const GIVES: readonly Gives[] = ["number", "string", "Item", "number[]", "string[]", "Item | null"];

const HEAD = `import "native:string";
import { console } from "native:console";
import { JSON } from "native:json";
import { Map } from "native:map";
import { background, parallel, worker } from "native:threads";

interface Item { id: number; name: string; weight: number; tags: string[]; next: Item | null; extra?: { deep: number; note?: string } }
const NAMES: readonly string[] = ["ash", "Birch", "cedar", "", "elm,oak"];
class Tally { private readonly seen = new Map<string, number>(); private total = 0; constructor(private readonly step: number) {}
  add(name: string, by: number): number { this.total += by * this.step; const now = (this.seen.get(name) ?? 0) + 1; this.seen.set(name, now); return this.total + now; }
  get size(): number { return this.seen.size; } }
class Refused extends Error { constructor(message: string, readonly code: number) { super(message); } }
function near(value: number): number { return value !== value || value > 1e9 || value < -1e9 ? 7 : value; }
function short(text: string): string { return text.length > 60 ? text.slice(0, 60) : text; }
function item(id: number, depth: number): Item {
  const made: Item = { id, name: (NAMES[id % 5] ?? "none") + String(id), weight: id * 0.75 - 2, tags: [], next: depth > 0 ? item(id + 1, depth - 1) : null };
  for (let at = 0; at < id % 4; at++) made.tags.push("t" + String(at * id));
  if (id % 3 === 0) made.extra = id % 2 === 0 ? { deep: id / 4 } : { note: "n" + String(id), deep: -id };
  return made;
}
function show(value: Item | null, depth: number): string {
  if (value === null || depth > 5) return "-";
  return String(value.id) + ":" + value.name + ":" + String(value.weight) + "[" + value.tags.join("|") + "]" + (value.extra === undefined ? "" : String(value.extra.deep) + (value.extra.note ?? "?")) + ">" + show(value.next, depth + 1);
}
function churn(rounds: number): number { let kept: Item[] = [], sum = 0; for (let at = 0; at < rounds; at++) { kept.push(item(at % 40, 2)); if (kept.length > 50) kept = kept.slice(25); sum += kept.length; } return sum; }
function said(error: unknown): string { return error instanceof Error ? error.name + " " + error.message : "other"; }
`;

class Threads {
  private made = 0;
  private readonly functions: { readonly name: string; readonly gives: Gives }[] = [];
  constructor(private state: number) {}
  private next(limit: number): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % limit;
  }
  private chance(percent: number): boolean { return this.next(100) < percent; }
  private pick<T>(list: readonly T[]): T { const one = list[this.next(list.length)]; if (one === undefined) throw new Error("nothing to pick"); return one; }
  private fresh(letter: string): string { return letter + String(this.made++); }

  /** Of `one`, an Item, and `by`, a number. */
  private number(deep: number): string {
    if (deep > 3) return this.pick(["by", "one.id", "one.weight", "one.tags.length", "3", "0.5", "-7"]);
    const n = (): string => this.number(deep + 1), s = (): string => this.string(deep + 1);
    switch (this.next(10)) {
      case 0: return `(${n()} ${this.pick(["+", "-", "*"])} ${n()})`;
      case 1: return `near(${n()} ${this.pick(["/", "%"])} ${n()})`;
      case 2: return `(${n()} ${this.pick(["&", "^", ">>", "<<"])} ${String(this.next(20))})`;
      case 3: return `${s()}.length`;
      case 4: return `(one.next?.${this.pick(["id", "weight", "next?.id", "extra?.deep"])} ?? ${n()})`;
      case 5: return `(one.extra?.deep ?? ${n()})`;
      case 6: return `Math.${this.pick(["floor", "abs", "sign", "round"])}(${n()})`;
      case 7: return `one.tags.reduce((sum, tag) => sum + tag.length, ${n()})`;
      case 8: return `churn(${String(20 + this.next(400))})`;
      default: return this.pick(["by", "one.id", "one.weight"]);
    }
  }
  private string(deep: number): string {
    if (deep > 3) return this.pick(["one.name", '"k"', '""', "String(by)"]);
    const n = (): string => this.number(deep + 1), s = (): string => this.string(deep + 1);
    switch (this.next(8)) {
      case 0: return `(${s()} + ${s()})`;
      case 1: return `String(${n()})`;
      case 2: return `${s()}.${this.pick(["toUpperCase()", "slice(1)", "trim()", 'replaceAll("a", "__")'])}`;
      case 3: return `one.tags.join(${this.pick(['","', '""'])})`;
      case 4: return `(one.extra?.note ?? ${s()})`;
      case 5: return `short(JSON.stringify(${this.pick(["one.tags", "{ a: by, b: one.name }"])}))`;
      case 6: return `show(one, ${String(this.next(4))})`;
      default: return "one.name";
    }
  }
  private value(gives: Gives): string {
    const n = (): string => this.number(1), s = (): string => this.string(1);
    switch (gives) {
      case "number": return `near(${n()})`;
      case "string": return `short(${s()})`;
      case "Item": return this.pick([`{ ...one, weight: near(${n()}) }`, `{ next: { ...one, next: null }, tags: [...one.tags, short(${s()})], name: short(${s()}), id: one.id, weight: 0.25 }`, "one"]);
      case "Item | null": return `(${n()} > ${n()} ? one.next : { ...one, tags: [] })`;
      case "number[]": return this.pick([`[near(${n()}), one.id]`, `one.tags.map((tag) => near(tag.length * ${n()}))`]);
      case "string[]": return this.pick([`[short(${s()}), one.name]`, `one.tags.filter((tag) => tag.length > ${n()})`]);
    }
  }
  private show(gives: Gives, name: string): string {
    switch (gives) {
      case "number": return `String(${name})`;
      case "string": return name;
      case "Item": case "Item | null": return `show(${name}, 0)`;
      case "number[]": case "string[]": return `(String(${name}.length) + "/" + ${name}.join(","))`;
    }
  }
  private work(): void { this.functions.push({ name: this.fresh("f"), gives: this.pick(GIVES) }); }

  private block(): string {
    const { name, gives } = this.pick(this.functions), id = this.fresh("b"), count = 1 + this.next(12), depth = this.next(4), by = this.pick(["2", "0.5", "-3", "many"]), tell = (what: string): string => `console.log("${id} " + ${what});`;
    switch (this.next(7)) {
      case 0: return `const ${id} = await parallel(items.slice(0, ${String(count)}), (one) => ${name}(one, ${by}));\n${tell(`${id}.map((r) => ${this.show(gives, "r")}).join(" ; ")`)}`;
      case 1: return `const ${id} = await parallel(items.slice(${String(this.next(6))}), (one, index) => { let sum = index; for (let at = 0; at < ${String(1 + this.next(5))}; at++) sum = near(sum + ${this.number(2)}); return { sum, label: label + String(index), from: one.next }; });\n`.replaceAll("by", "many")
        + tell(`${id}.map((r) => String(r.sum) + r.label + show(r.from, 3)).join(" ; ")`);
      case 2: return `const ${id} = items.slice(0, ${String(count)}).map((one) => background(() => ${name}(one, ${by})));\nfor (const r of await Promise.all(${id})) ${tell(this.show(gives, "r"))}`;
      case 3: return `const ${id} = await background(() => { const all: Item[] = []; for (let at = 0; at < ${String(count)}; at++) all.push(item(at + many, ${String(depth)})); return all.map((one) => { const r = ${name}(one, ${by}); return ${this.show(gives, "r")}; }); });\n${tell(`${id}.join(" ; ")`)}`;
      case 4: return `const ${id} = worker(() => { const tally = new Tally(many); let sent = 0; return (one: Item) => { sent++; const by = tally.add(one.name, one.weight); const r = ${name}(one, by); return String(sent) + "," + String(tally.size) + "," + ${this.show(gives, "r")}; }; });\n`
        + `const ${id}all: Promise<string>[] = [];\nfor (const one of items.slice(0, ${String(count)})) { ${id}all.push(${id}.send(one)); ${id}all.push(${id}.send(item(one.id % 3, ${String(depth)}))); }\nfor (const r of await Promise.all(${id}all)) ${tell("r")}\n${id}.close();`;
      case 5: return `try { const ${id} = await parallel(items, (one, index) => { if (index === ${String(this.next(14))}) throw new ${this.pick(['RangeError("no " + one.name)', 'Error("no " + String(many))', 'Refused("no " + label, index)'])}; const r = ${name}(one, ${by}); return ${this.show(gives, "r")}; });\n${tell(`${id}.join(" ; ")`)} } catch (error) { ${tell("said(error)")} }`;
      default: return `const ${id} = worker(() => { let last = ""; return (by: number) => { if (by === ${String(this.next(5))}) throw new Error("by " + last); const one = item(by + many, ${String(depth)}); last = ${this.show(gives, `${name}(one, by)`)}; return last; }; });\n`
        + `for (let at = 0; at < 5; at++) { try { ${tell(`await ${id}.send(at)`)} } catch (error) { ${tell("said(error)")} } }\n${id}.close();`;
    }
  }
  program(seed: number): string {
    for (let at = 0; at < 4; at++) this.work();
    const functions = this.functions.map(({ name, gives }) => `function ${name}(one: Item, by: number): ${gives} {${this.chance(40) ? `\n  if (by > 1000 && one.id > by) throw new Error("${name} " + one.name);` : ""}${this.chance(50) ? `\n  if (${this.number(2)} > ${this.number(2)}) return ${this.value(gives)};` : ""}\n  return ${this.value(gives)};\n}\n`).join("");
    let blocks = "";
    for (let at = 0; at < 6; at++) blocks += `{\n${this.block()}\n}\n`;
    return `${HEAD}${functions}async function main(): Promise<void> {\nconsole.log("program t${String(seed)}");\nconst items: Item[] = [], many = ${String(1 + this.next(6))}, label = "l${String(seed)}";\nfor (let at = 0; at < 14; at++) items.push(item(at * many, at % 3));\n${blocks}console.log("end");\n}\nexport const done: Promise<void> = main().then(() => {}, (error: unknown) => { console.log("main threw " + said(error)); });\n`;
  }
}

export function generateThreads(seed: number): string { return new Threads(seed).program(seed); }
if (import.meta.main) console.log(generateThreads(Number(process.argv[2] ?? 1)));
