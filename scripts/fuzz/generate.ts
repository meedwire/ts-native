/**
 * A random program of TS Native Strong: well typed, always ends, prints what it computed. The same seed gives the same
 * program. What it prints in Bun is what it must print compiled (Yang et al., "Finding and Understanding Bugs in C
 * Compilers", PLDI 2011).
 */
/** What can be left out (`run.ts --without=`), to see past a defect that is known. */
export const FEATURES = ["classes", "optional", "wide", "closures", "unions", "collections", "throws", "async", "fractions", "memory", "syntax", "chosen", "spread", "waiting", "order", "turned", "letters", "pairs"] as const;
export type Feature = typeof FEATURES[number];
/**
 * Defects that are known and open: left out unless `run.ts --open`, or every program would only find them again. Corrected, it leaves this
 * list and its programs go to `corpus/`. `chosen`: a method of a Map or Set that `?:` or `??` chose. `spread`: `[...set]`, `[...map.keys()]`.
 * `waiting`: `await` in the body of a `for...of` over a Set or over what a Map gives.
 * `order`: the keys of `{ ...one, x }` in the order of JSON; without it the fields are put in a fixed one before they are shown.
 * `turned`: a literal with its fields in another order than its type has them, and each one still run in the order written.
 * `letters`: text with accents and CJK, and the operations that count in it. `pairs`: letters that take two units (emoji), where a cut can
 * leave half of one.
 */
export const OPEN: readonly Feature[] = ["order"];

type ClassName = `K${number}`;
type MaybeClass = `${ClassName} | null`;
type Plain = "number" | "string" | "boolean" | "number[]" | "string[]" | "Point" | "Point[]" | "Point | null" | "number | undefined" | "number | string" | "Opt" | "Shape" | "F" | "Set<number>" | "Map<string, number>";
export type Kind = Plain | ClassName | MaybeClass;
const isClass = (kind: Kind): kind is ClassName => /^K\d+$/.test(kind);
const isMaybeClass = (kind: Kind): kind is MaybeClass => /^K\d+ \| null$/.test(kind);

interface Name { readonly name: string; readonly kind: Kind; readonly fixed: boolean }
/** `rank`: a method only uses members of a lower one, in any class, so that every program ends. */
interface Member { readonly name: string; readonly kind: Kind; readonly what: "field" | "getter" | "method"; readonly takes: readonly Kind[]; readonly rank: number; readonly fixed: boolean }
interface Class { readonly name: ClassName; readonly base: Class | undefined; readonly members: readonly Member[] }
interface Helper { readonly name: string; readonly takes: readonly Kind[]; readonly gives: Kind }

const KINDS: readonly Kind[] = ["number", "number", "string", "string", "boolean", "number[]", "string[]", "Point", "Point[]", "Point | null", "number | undefined", "number | string"];
const PLAIN: readonly Kind[] = ["number", "string", "boolean"];
const HELD: readonly Kind[] = ["number", "number", "string", "boolean", "number[]", "Point | null", "number | undefined"];

const HEAD = `import "native:string";
import { console } from "native:console";
import { Map } from "native:map";
import { Set } from "native:set";
import { JSON } from "native:json";

interface Point { x: number; y: number; tag: string; next: Point | null }
let steps = 0;
function tick(): void { steps++; if (steps > 20000) throw new Error("too many steps"); }
let rounds = 0;
function many(count: number): number { rounds += count; return rounds > 40000 ? 2 : count; }
function point(x: number, y: number, tag: string, next: Point | null): Point { return { x, y, tag, next }; }
function near(value: number): number { return value !== value || value > 1e9 || value < -1e9 ? 7 : value; }
function fieldsOf(json: string): string { return json.replaceAll("{", "").replaceAll("}", "").split(",").sort().join(","); }
function short(value: string): string { return value.length > 60 ? value.slice(0, 60) : value; }
function lettersOf(text: string): string { let out = ""; for (const one of text) out = one + "." + out; return out; }
function at(list: number[], index: number): number { return list.length === 0 ? 3 : list[Math.abs(Math.trunc(near(index))) % list.length]!; }
function textAt(list: string[], index: number): string { return list.length === 0 ? "none" : list[Math.abs(Math.trunc(near(index))) % list.length]!; }
function pointAt(list: Point[], index: number): Point { return list.length === 0 ? point(1, 2, "none", null) : list[Math.abs(Math.trunc(near(index))) % list.length]!; }
function showPoint(value: Point | null, depth: number): string {
  return value === null ? "null" : "{" + String(value.x) + "," + String(value.y) + "," + value.tag + "," + (depth > 3 ? "." : showPoint(value.next, depth + 1)) + "}";
}
function none(): Point | null { return null; }
function empty(): number | undefined { return undefined; }
function nums(value: number[]): number[] { return value; }
function whole(value: Point): Point { return value; }
function maybePoint(value: Point | null): Point | null { return value; }
function maybeNumber(value: number | undefined): number | undefined { return value; }
function either(value: number | string): number | string { return value; }
function yes(): boolean { return steps >= 0; }
class Dot { extra = 1; tag: string; more = "dot"; next: Point | null = null; y: number; x: number; constructor(x: number, y: number, tag: string) { this.x = x; this.y = y; this.tag = tag; } }
interface Opt { a: number; b?: number; c?: string; d?: Opt }
function anOpt(value: Opt): Opt { return value; }
function showOpt(value: Opt, depth: number): string { return "<" + String(value.a) + "," + String(value.b) + "," + String(value.c) + "," + (value.d === undefined || depth > 2 ? "-" : showOpt(value.d, depth + 1)) + ">"; }
type Shape = { kind: "circle"; r: number } | { kind: "rect"; w: number; h: number } | { kind: "text"; s: string; inner: Shape | null };
function aShape(value: Shape): Shape { return value; }
function area(value: Shape, depth: number): number {
  switch (value.kind) { case "circle": return near(value.r * 2); case "rect": return near(value.w * value.h); case "text": return value.s.length + (value.inner === null || depth > 3 ? 0 : area(value.inner, depth + 1)); }
}
function showShape(value: Shape, depth: number): string {
  if (value.kind === "circle") return "c" + String(value.r);
  if ("w" in value) return "r" + String(value.w) + "x" + String(value.h);
  return "t" + value.s + (value.inner === null || depth > 3 ? "" : "(" + showShape(value.inner, depth + 1) + ")");
}
type F = () => number;
function counter(from: number, by: number): F { let now = near(from); return () => { now = near(now + by); return now; }; }
function showSet(value: Set<number>): string { let text = ""; for (const one of value) text += String(one) + " "; return text + "#" + String(value.size); }
function showMap(value: Map<string, number>): string { let text = ""; for (const key of value.keys()) text += key + "=" + String(value.get(key)) + " "; return text + "#" + String(value.size); }
function sameSet(value: Set<number>): Set<number> { return value; }
function sameMap(value: Map<string, number>): Map<string, number> { return value; }
function setOf(list: number[]): Set<number> { const out = new Set<number>(); for (const one of list) out.add(one); return out; }
function mapOf(list: string[], from: number): Map<string, number> { const out = new Map<string, number>(); for (const one of list) out.set(one, near(from + out.size)); return out; }
class Oops extends Error { constructor(message: string, readonly code: number) { super(message); this.name = "Oops"; } }
function said(error: unknown): string { return error instanceof Oops ? error.name + String(error.code) + error.message : error instanceof Error ? error.message : "?"; }
function rest(first: number, second = near(first * 2), ...more: number[]): number { let sum = near(first + second); for (const one of more) sum = near(sum + one); return sum + more.length; }
async function later<T>(value: T): Promise<T> { await null; return value; }
async function broken(message: string, code: number): Promise<number> { await null; if (code !== 0) throw new Oops(message, code); return message.length; }
class Counter {
  protected total: number;
  static made = 0;
  constructor(start: number, readonly label: string) { this.total = start; Counter.made++; }
  get value(): number { return this.total; }
  set value(next: number) { this.total = near(next); }
  add(by: number): this { this.total = near(this.total + by); return this; }
  describe(): string { return this.label + ":" + String(this.total); }
}
class Loud extends Counter {
  private times = 0;
  override add(by: number): this { this.times++; return super.add(by * 2); }
  override describe(): string { return super.describe() + "!" + String(this.times); }
}
`;

class Generator {
  private state: number;
  private made = 0;
  private depth = 0;
  private scopes: Name[][] = [[]];
  private helpers: Helper[] = [];
  private readonly classes: Class[] = [];
  private rank = Infinity;
  private awaits = false;
  constructor(seed: number, private readonly without: readonly Feature[]) { this.state = (seed * 2654435761 + 12345) >>> 0; }

  private next(limit: number): number {
    this.state = (this.state + 0x6D2B79F5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % limit;
  }
  private pick<T>(list: readonly T[]): T { return list[this.next(list.length)]!; }
  private chance(percent: number): boolean { return this.next(100) < percent; }
  private fresh(letter: string): string { return letter + String(this.made++); }
  private declare(name: string, kind: Kind, fixed: boolean): void { this.scopes[this.scopes.length - 1]!.push({ name, kind, fixed }); }
  private known(kind: Kind, writable: boolean): Name | undefined {
    const all = this.scopes.flat().filter((one) => one.kind === kind && (!writable || !one.fixed));
    return all.length === 0 ? undefined : this.pick(all);
  }
  private inScope(names: readonly Name[], body: () => string): string {
    this.scopes.push([...names]);
    const text = body();
    this.scopes.pop();
    return text;
  }

  private has(feature: Feature): boolean { return !this.without.includes(feature); }
  private inLambda(names: readonly Name[], body: () => string): string {
    const { awaits } = this;
    this.awaits = false;
    const text = this.inScope(names, body);
    this.awaits = awaits;
    return text.startsWith("{") ? `(${text})` : text; // after `=>` a brace opens a block
  }
  private kinds(): Kind[] {
    const all = [...KINDS];
    if (this.has("optional")) all.push("Opt");
    if (this.has("unions")) all.push("Shape");
    if (this.has("closures")) all.push("F");
    if (this.has("collections")) all.push("Set<number>", "Map<string, number>");
    for (const { name } of this.classes) all.push(name, `${name} | null`);
    return all;
  }
  /** Those of a class and of what it extends, once each. */
  private membersOf(name: string): Member[] {
    const out: Member[] = [];
    for (let one = this.classes.find((all) => all.name === name); one !== undefined; one = one.base) for (const member of one.members) if (!out.some((all) => all.name === member.name)) out.push(member);
    return out;
  }
  /** A member that gives KIND of an object made here: `new K1(...).m0(...)`, or with `?.` of one that may be null. */
  private member(kind: Kind, deep: number, maybe: boolean): string | undefined {
    const all = this.classes.flatMap(({ name }) => this.membersOf(name).filter((one) => one.kind === kind && one.rank < this.rank).map((one) => ({ name, one })));
    if (all.length === 0) return undefined;
    const { name, one } = this.pick(all), object = maybe ? `maybe${name}(${this.expr(`${name} | null`, deep + 1)})?` : this.expr(name, deep + 1);
    return `${object}.${one.name}${one.what === "method" ? `(${one.takes.map((take) => this.expr(take, deep + 2)).join(", ")})` : ""}`;
  }

  /** A Map or a Set a method is called on. */
  private held(kind: "Set<number>" | "Map<string, number>", deep: number): string {
    const text = this.expr(kind, deep);
    return text.startsWith("(") && !this.has("chosen") ? `${kind === "Set<number>" ? "sameSet" : "sameMap"}(${text})` : text;
  }

  expr(kind: Kind, deep = 0): string {
    const name = this.known(kind, false);
    if (name !== undefined && this.chance(deep > 2 ? 85 : 35)) return name.name;
    if (deep > 3) return this.literal(kind);
    const helper = this.helpers.filter((one) => one.gives === kind);
    if (helper.length > 0 && this.chance(12)) {
      const one = this.pick(helper);
      return `${one.name}(${one.takes.map((take) => this.expr(take, deep + 2)).join(", ")})`;
    }
    if (this.awaits && this.chance(10)) return `(await later(${this.wide(kind, this.expr(kind, deep + 1))}))`;
    if (this.chance(8)) { const text = this.member(kind, deep, false); if (text !== undefined) return text; }
    if (isClass(kind)) {
      const below = this.classes.filter((one) => one.base?.name === kind);
      return below.length > 0 && this.chance(50) ? this.expr(this.pick(below).name, deep + 1) : `new ${kind}(${this.expr("number", deep + 1)}, ${this.expr("string", deep + 1)})`;
    }
    if (isMaybeClass(kind)) { const name = this.classes.find((one) => kind.startsWith(`${one.name} `))?.name; return name === undefined || this.chance(30) ? this.literal(kind) : this.expr(name, deep + 1); }
    if (this.chance(10)) return `(${this.expr("boolean", deep + 1)} ? ${this.expr(kind, deep + 1)} : ${this.expr(kind, deep + 1)})`;
    const n = (): string => this.expr("number", deep + 1), s = (): string => this.expr("string", deep + 1), b = (): string => this.expr("boolean", deep + 1);
    switch (kind) {
      case "number": return this.number(deep, n, s, b);
      case "string": return this.string(deep, n, s, b);
      case "Opt": return `anOpt(${this.optional(deep)})`;
      case "Shape": return `aShape(${this.shape(deep)})`;
      case "F": return this.chance(50) ? `counter(${n()}, ${n()})` : `() => near(${this.inLambda([], () => this.expr("number", deep + 1))})`;
      case "Set<number>": return `setOf(${this.expr("number[]", deep + 1)})`;
      case "Map<string, number>": return `mapOf(${this.expr("string[]", deep + 1)}, ${n()})`;
      case "boolean": switch (this.next(this.has("collections") ? 12 : 9)) {
        case 0: return `(${n()} ${this.pick(["<", "<=", ">", ">=", "===", "!=="])} near(${n()}))`;
        case 1: return `(${s()} ${this.pick(["===", "!==", "<", ">"])} short(${s()}))`;
        case 2: return `(${b()} && ${b()})`;
        case 3: return `(${b()} || ${b()})`;
        case 4: return `!${b()}`;
        case 5: return `${s()}.includes(${s()})`;
        case 6: return `${this.expr("number[]", deep + 1)}.includes(${n()})`;
        case 9: return `${this.held("Set<number>", deep + 1)}.has(${n()})`;
        case 10: return `${this.held("Map<string, number>", deep + 1)}.has(${s()})`;
        case 11: return `${this.held("Set<number>", deep + 1)}.delete(${n()})`;
        case 7: return `(maybePoint(${this.expr("Point | null", deep + 1)}) === null)`;
        default: { const v = this.fresh("v"); return `${this.expr("number[]", deep + 1)}.${this.pick(["some", "every"])}((${v}) => ${this.inLambda([{ name: v, kind: "number", fixed: true }], () => this.expr("boolean", deep + 2))})`; }
      }
      case "number[]": switch (this.next(this.has("spread") ? 8 : 7)) {
        case 7: return this.chance(50) ? `[...${this.expr("Set<number>", deep + 1)}]` : `[...${this.expr("Map<string, number>", deep + 1)}.values()]`;
        case 0: return `[${n()}, ${n()}, ${n()}]`;
        case 1: return `[...${this.expr("number[]", deep + 1)}, ${n()}]`;
        case 2: { const v = this.fresh("v"); return `${this.expr("number[]", deep + 1)}.map((${v}) => ${this.inLambda([{ name: v, kind: "number", fixed: true }], () => this.expr("number", deep + 2))})`; }
        case 3: { const v = this.fresh("v"); return `${this.expr("number[]", deep + 1)}.filter((${v}) => ${this.inLambda([{ name: v, kind: "number", fixed: true }], () => this.expr("boolean", deep + 2))})`; }
        case 4: { const v = this.fresh("v"); return `${this.expr("Point[]", deep + 1)}.map((${v}) => ${v}.${this.pick(["x", "y"])})`; }
        case 5: return `${this.expr("number[]", deep + 1)}.slice(${String(this.next(3))})`;
        default: { const v = this.fresh("v"); return `${this.expr("string[]", deep + 1)}.map((${v}) => ${v}.length)`; }
      }
      case "string[]": switch (this.next(this.has("spread") ? 6 : 5)) {
        case 5: return `[...${this.expr("Map<string, number>", deep + 1)}.keys()]`;
        case 0: return `[${s()}, ${s()}]`;
        case 1: return `[${s()}, ...${this.expr("string[]", deep + 1)}]`;
        case 2: { const v = this.fresh("v"); return `${this.expr("number[]", deep + 1)}.map((${v}) => ${this.inLambda([{ name: v, kind: "number", fixed: true }], () => this.expr("string", deep + 2))})`; }
        case 3: return `${s()}.split(${this.pick(['"a"', '","', '" "'])})`;
        default: return `${this.expr("string[]", deep + 1)}.slice(0, ${String(1 + this.next(4))})`;
      }
      case "Point": switch (this.next(this.has("wide") ? 5 : 4)) {
        case 4: return `whole(new Dot(${n()}, ${n()}, ${s()}))`;
        case 0: return `{ ...${this.expr("Point", deep + 1)}, ${this.pick([`x: ${n()}`, `tag: ${s()}`, `next: null`])} }`;
        case 1: return `pointAt(${this.expr("Point[]", deep + 1)}, ${n()})`;
        case 2: return `(maybePoint(${this.expr("Point | null", deep + 1)}) ?? ${this.expr("Point", deep + 1)})`;
        default: return `point(${n()}, ${n()}, ${s()}, ${this.expr("Point | null", deep + 1)})`;
      }
      case "Point[]": switch (this.next(3)) {
        case 0: return `[${this.expr("Point", deep + 1)}, ${this.expr("Point", deep + 1)}]`;
        case 1: { const v = this.fresh("v"); return `${this.expr("Point[]", deep + 1)}.filter((${v}) => ${v}.x ${this.pick(["<", ">"])} ${this.inLambda([], n)})`; }
        default: { const v = this.fresh("v"); return `${this.expr("number[]", deep + 1)}.map((${v}) => point(${v}, ${this.inLambda([], n)}, ${this.inLambda([], s)}, null))`; }
      }
      case "Point | null": return this.chance(25) ? "none()" : this.chance(40) ? `${this.expr("Point", deep + 1)}.next` : this.expr("Point", deep + 1);
      case "number | undefined": { const v = this.fresh("v"), chained = this.chance(30) ? this.member("number", deep, true) : undefined;
        if (chained !== undefined) return chained;
        if (this.has("optional") && this.chance(25)) return `${this.expr("Opt", deep + 1)}.${this.pick(["b", "d?.a", "d?.b", "d?.d?.b", "c?.length"])}`;
        if (this.has("collections") && this.chance(20)) return `${this.held("Map<string, number>", deep + 1)}.get(${s()})`;
        return this.chance(20) ? "empty()" : this.chance(40) ? `maybePoint(${this.expr("Point | null", deep + 1)})?.${this.pick(["x", "y", "next?.x", "tag.length"])}`
          : this.chance(50) ? `${this.expr("number[]", deep + 1)}.find((${v}) => ${v} > ${this.inLambda([], n)})` : n(); }
      case "number | string": return this.chance(50) ? n() : s();
    }
  }

  private literal(kind: Kind): string {
    if (isClass(kind)) return `new ${kind}(3, "k")`;
    if (isMaybeClass(kind)) return `no${kind.split(" ")[0] ?? ""}()`;
    switch (kind) {
      case "Opt": return this.pick(["anOpt({ a: 1 })", "anOpt({ a: 2, c: \"cc\", d: { a: 3, b: 4.5 } })"]);
      case "Shape": return this.pick(['aShape({ kind: "circle", r: 1.5 })', 'aShape({ kind: "text", s: "in", inner: { kind: "rect", w: 2, h: 3 } })']);
      case "F": return "counter(1, 2)";
      case "Set<number>": return "setOf([1, 2, 2.5])";
      case "Map<string, number>": return 'mapOf(["a", "b"], 1)';
      case "number": if (this.has("fractions") && this.chance(35)) return this.pick(["0.1", "0.2", "1e-7", "123456.789", "2147483647", "-2147483648", "4294967296", "1e21", "0.1 + 0.2", "1 / 3", "-0.75", "9007199254740991"].map((one) => `(${one})`)); else return this.pick(["0", "1", "2", "-1", "7", "0.5", "255", "-13", "1000003", "3.25"]);
      case "string": if (this.has("letters") && this.chance(50)) return this.letters(); return this.pick(['""', '"a"', '"abc"', '"x,y,z"', '" pad "', '"Zz"', '"10"', "`t`"]);
      case "boolean": return this.pick(["yes()", "!yes()"]);
      case "number[]": return this.pick(["[1].slice(1)", "[1, 2, 3]", "[5, 0, -4, 2.5]"]);
      case "string[]": return this.pick(['[""].slice(1)', '["p", "q"]', '["", "aa", "b"]']);
      case "Point": return 'point(4, 5, "lit", null)';
      case "Point[]": return this.pick(['[point(1, 1, "out", null)].slice(1)', '[point(6, 7, "one", null), point(8, 9, "two", null)]']);
      case "Point | null": return "none()";
      case "number | undefined": return this.pick(["empty()", "maybeNumber(11)"]);
      case "number | string": return this.pick(["either(12)", 'either("tx")']);
    }
  }

  /** `～` comes after an emoji in UTF-16 units and before it in bytes; the wide spaces are for `trim`. */
  private letters(): string {
    const pairs = ['"🙂"', '"a🙂b"', '"𠮷野"', '"\\u{1F469}\\u200D\\u{1F467}"', '"\\uD83D\\uDE00!"'];
    return this.pick(['"é"', '"ação"', '"Straße"', '"日本語"', '"e\\u0301"', '"～"', '"\\u00a0à\\u3000"', '"É,ñ,€"', ...(this.has("pairs") ? pairs : [])]);
  }
  /** `typeof x` alone has the type of its eight names, and the field it goes to would take no other text. */
  private anyText(text: string): string { return text.includes("typeof") ? `short(${text})` : text; }
  private optional(deep: number): string {
    const parts = [`a: ${this.expr("number", deep + 1)}`];
    if (this.chance(50)) parts.push(`b: ${this.expr("number", deep + 1)}`);
    if (this.chance(50)) parts.push(`c: ${this.expr("string", deep + 1)}`);
    if (this.chance(40)) parts.push(`d: ${deep > 2 ? "{ a: 0 }" : this.optional(deep + 1)}`);
    // Written in any order: where each one is does not follow the type.
    return `{ ${(this.chance(50) && this.has("turned") ? parts.reverse() : parts).join(", ")} }`;
  }
  private shape(deep: number): string {
    switch (this.next(3)) {
      case 0: return `{ kind: "circle", r: ${this.expr("number", deep + 1)} }`;
      case 1: return `{ kind: "rect", ${this.chance(50) || !this.has("turned") ? `w: ${this.expr("number", deep + 1)}, h: ${this.expr("number", deep + 1)}` : `h: ${this.expr("number", deep + 1)}, w: ${this.expr("number", deep + 1)}`} }`;
      default: return `{ kind: "text", s: ${this.expr("string", deep + 1)}, inner: ${deep > 2 || this.chance(50) ? "null" : this.expr("Shape", deep + 1)} }`;
    }
  }
  /** What only a construction that may be left out gives. */
  private more(kind: "number" | "string", deep: number): string | undefined {
    const n = (): string => this.expr("number", deep + 1), s = (): string => this.expr("string", deep + 1), all: (() => string)[] = [];
    if (kind === "number") {
      if (this.has("optional")) all.push(() => `(${this.expr("Opt", deep + 1)}.${this.pick(["b", "d?.b", "d?.c?.length"])} ?? ${n()})`, () => { const one = this.member("number", deep, true); return one === undefined ? n() : `(${one} ?? ${n()})`; });
      if (this.has("unions")) all.push(() => `area(${this.expr("Shape", deep + 1)}, 0)`, () => { const v = this.fresh("u"); return `((${v}: number | string | null): number => ${v} === null ? ${this.inLambda([], n)} : typeof ${v} === "number" ? ${v} * 2 : ${v}.length)(${this.pick([n, s, () => "null"])()})`; });
      if (this.has("closures")) all.push(() => `${this.known("F", false)?.name ?? `counter(${n()}, 1)`}()`);
      if (this.has("collections")) all.push(() => `${this.expr(this.pick<Kind>(["Set<number>", "Map<string, number>"]), deep + 1)}.size`, () => `(${this.held("Map<string, number>", deep + 1)}.get(${s()}) ?? ${n()})`);
      if (this.has("fractions")) all.push(() => `Math.sqrt(Math.abs(${n()}))`, () => `near(${n()} * 0.1)`, () => `near((${n()}) ** 2)`, () => `Number(near(${n()}).toFixed(${String(this.next(4))}))`, () => `(${n()} / 3)`);
      if (this.has("syntax")) all.push(() => `rest(${n()}${this.chance(60) ? `, ${n()}, ...${this.expr("number[]", deep + 1)}` : ""})`, () => `(${this.expr("number[]", deep + 1)}.at(-1) ?? ${n()})`);
      if (this.has("letters")) all.push(() => `near(${s()}.charCodeAt(${String(this.next(4))}))`, () => `([...${s()}].at(${String(this.next(4))})?.length ?? ${n()})`, () => `${s()}.split("").length`, () => `[...${s()}].length`);
      if (this.classes.length > 1) all.push(() => { const v = this.fresh("o"), base = this.pick(this.classes), one = this.pick(this.classes.filter((other) => other.base === base).concat(base)), field = this.membersOf(one.name).find((all) => all.kind === "number" && all.what === "field"); return field === undefined ? n() : `((${v}: ${base.name}): number => ${v} instanceof ${one.name} ? ${v}.${field.name} : -1)(${this.expr(base.name, deep + 1)})`; });
    } else {
      if (this.has("wide")) all.push(() => {
        const kind = this.pick<Kind>(["Point", "number[]"]), text = `JSON.stringify(${this.expr(kind, deep + 1)})`;
        return `short(${kind === "Point" && !this.has("order") ? `fieldsOf(${text})` : text})`;
      });
      if (this.has("optional")) all.push(() => `(${this.expr("Opt", deep + 1)}.${this.pick(["c", "d?.c", "d?.c?.toUpperCase()"])} ?? ${s()})`, () => { const one = this.member("string", deep, true); return one === undefined ? s() : `(${one} ?? ${s()})`; });
      if (this.has("letters")) all.push(() => `lettersOf(${s()})`, () => `${s()}.charAt(${String(this.next(4))})`, () => `(${s()}.at(-${String(1 + this.next(3))}) ?? ${s()})`, () => `[...${s()}].reverse().join("")`,
        () => `${s()}.split(${this.pick(['""', '"é"', '"本"'])}).join("|")`, () => `${s()}.${this.pick(["padStart", "padEnd"])}(${String(this.next(9))}, "é本")`, () => `short(JSON.stringify(${s()}))`,
        () => `${s()}.replaceAll(${this.pick(['"é"', '"本"', '"ã"'])}, ${this.pick(['""', '"ü"', '"a"'])})`);
      if (this.has("unions")) all.push(() => `showShape(${this.expr("Shape", deep + 1)}, 0)`);
      if (this.has("fractions")) all.push(() => `near(${n()}).toFixed(${String(this.next(4))})`);
      if (this.has("collections")) all.push(() => `${this.pick([() => `showSet(${this.expr("Set<number>", deep + 1)})`, () => `showMap(${this.expr("Map<string, number>", deep + 1)})`])()}`);
    }
    return all.length === 0 ? undefined : this.pick(all)();
  }

  private number(deep: number, n: () => string, s: () => string, b: () => string): string {
    if (this.chance(35)) { const text = this.more("number", deep); if (text !== undefined) return text; }
    switch (this.next(19)) {
      case 0: case 1: return `(${n()} ${this.pick(["+", "-", "*"])} ${n()})`;
      case 2: return `near(${n()} ${this.pick(["/", "%"])} ${n()})`;
      case 3: {
        const left = n(), sign = this.pick(["&", "|", "^", "<<", ">>", ">>>"]), right = this.pick([n(), String(this.next(33))]);
        // `a << f(new Set<number>())` does not parse in TypeScript: it takes what is after the first `<` for type arguments.
        return `(${left} ${sign} ${sign === "<<" ? right.replaceAll("new Set<number>(", "setOf(") : right})`;
      }
      case 4: return `Math.${this.pick(["floor", "ceil", "abs", "trunc", "sign", "round"])}(${n()})`;
      case 5: return `Math.${this.pick(["max", "min"])}(${n()}, ${n()})`;
      case 6: return `${s()}.length`;
      case 7: return `${s()}.${this.pick(["indexOf", "lastIndexOf"])}(${s()})`;
      case 8: return `at(${this.expr("number[]", deep + 1)}, ${n()})`;
      case 9: { const a = this.fresh("a"), v = this.fresh("v");
        return `${this.expr("number[]", deep + 1)}.reduce((${a}, ${v}) => near(${this.inLambda([{ name: a, kind: "number", fixed: true }, { name: v, kind: "number", fixed: true }], () => this.expr("number", deep + 2))}), ${n()})`; }
      case 10: return `${this.expr("Point", deep + 1)}.${this.pick(["x", "y", "tag.length"])}`;
      case 11: return `(maybePoint(${this.expr("Point | null", deep + 1)})?.${this.pick(["x", "y", "next?.y", "next?.tag.length"])} ?? ${n()})`;
      case 12: return `(maybeNumber(${this.expr("number | undefined", deep + 1)}) ?? ${n()})`;
      case 13: return `${this.expr("number[]", deep + 1)}.${this.pick(["length", `indexOf(${n()})`, "slice().reverse().length"])}`;
      case 14: return `(${b()} ? 1 : 0)`;
      case 15: return `-${n().replace(/^-/, "")}`;
      case 16: return `new ${this.pick(["Counter", "Loud"])}(${n()}, ${s()}).add(${n()}).add(${n()}).value`;
      case 17: return `new Set<number>(${this.expr("number[]", deep + 1)}).size`;
      default: { const t = this.fresh("t"), i = this.fresh("i");
        return `(() => { let ${t} = ${this.inLambda([], n)}; for (let ${i} = 0; ${i} < ${String(1 + this.next(4))}; ${i}++) ${t} = near(${t} + ${i} * ${this.inLambda([], n)}); return ${t}; })()`; }
    }
  }

  private string(deep: number, n: () => string, s: () => string, b: () => string): string {
    if (this.chance(25)) { const text = this.more("string", deep); if (text !== undefined) return text; }
    switch (this.next(17)) {
      case 0: case 1: return `(${s()} + ${s()})`;
      case 2: return `String(${this.pick([n, b])()})`;
      case 3: return "`" + `${this.pick(["k=", ""])}\${${n()}}|\${${s()}}` + "`";
      case 4: return `${s()}.${this.pick(["toUpperCase", "toLowerCase", "trim"])}()`;
      case 5: return `${s()}.slice(${String(this.next(3))}${this.chance(50) ? `, ${String(2 + this.next(5))}` : ""})`;
      case 6: return `${s()}.replaceAll(${this.pick(['"a"', '","', '"1"'])}, ${this.pick(['""', '"-"', '"aa"'])})`;
      case 7: return `${this.expr("number[]", deep + 1)}.join(${this.pick(['","', '""', '"-"'])})`;
      case 8: return `${this.expr("string[]", deep + 1)}.join(${this.pick(['","', '"+"'])})`;
      case 9: return `textAt(${this.expr("string[]", deep + 1)}, ${n()})`;
      case 10: return `${this.expr("Point", deep + 1)}.tag`;
      case 11: return `(maybePoint(${this.expr("Point | null", deep + 1)})?.${this.pick(["tag", "next?.tag", "tag.toUpperCase()"])} ?? ${s()})`;
      case 12: return `${s()}.${this.pick(["padStart", "padEnd"])}(${String(this.next(9))}, "0")`;
      case 13: return `new ${this.pick(["Counter", "Loud"])}(${n()}, ${s()}).add(${n()}).describe()`;
      case 14: return `showPoint(${this.expr("Point | null", deep + 1)}, 0)`;
      case 15: return `String(${this.expr("number | string", deep + 1)})`;
      default: return `(typeof ${this.known("number | string", false)?.name ?? "steps"})`;
    }
  }

  show(name: string, kind: Kind): string {
    if (isClass(kind)) return `${name}.show()`;
    if (isMaybeClass(kind)) return `(${name}?.show() ?? "no")`;
    switch (kind) {
      case "Opt": return `showOpt(${name}, 0)`;
      case "Shape": return `showShape(${name}, 0)`;
      case "F": return `String(${name}()) + "," + String(${name}())`;
      case "Set<number>": return `showSet(${name})`;
      case "Map<string, number>": return `showMap(${name})`;
      case "string": return name;
      case "number": case "boolean": case "number | undefined": case "number | string": return `String(${name})`;
      case "number[]": case "string[]": return `${name}.join(";")`;
      case "Point": case "Point | null": return `showPoint(${name}, 0)`;
      case "Point[]": { const v = this.fresh("v"); return `${name}.map((${v}) => showPoint(${v}, 0)).join(";")`; }
    }
  }

  /** Behind a call, so that the checker does not narrow the name to what it was given. */
  private wide(kind: Kind, value: string): string {
    if (isMaybeClass(kind)) return `maybe${kind.split(" ")[0] ?? ""}(${value})`;
    return kind === "Point | null" ? `maybePoint(${value})` : kind === "number | undefined" ? `maybeNumber(${value})` : kind === "number | string" ? `either(${value})` : kind === "boolean" ? `(${value} && yes())` : value;
  }

  private block(count: number, inLoop: boolean): string {
    return this.inScope([], () => { let text = ""; for (let i = 0; i < count; i++) text += this.statement(inLoop); return text; });
  }

  private statement(inLoop: boolean): string {
    const pad = "  ".repeat(this.depth + 1), roll = this.next(this.depth > 2 ? 9 : 22);
    if (this.depth <= 2 && this.chance(35)) { const text = this.moreStatement(pad, inLoop); if (text !== undefined) return text; }
    const nested = (body: () => string): string => { this.depth++; const text = body(); this.depth--; return text; };
    if (roll < 4) {
      const kind = this.pick(this.kinds()), name = this.fresh("x"), fixed = this.chance(40), value = this.wide(kind, this.expr(kind));
      this.declare(name, kind, fixed);
      return `${pad}${fixed ? "const" : "let"} ${name}: ${kind} = ${value};\n`;
    }
    if (roll < 7) {
      const kind = this.pick(this.kinds()), target = this.known(kind, true);
      if (target === undefined) return `${pad}log(${this.expr("string")});\n`;
      if (kind === "number" && this.chance(40)) return `${pad}${this.pick([`${target.name}++`, `${target.name}--`, `${target.name} += ${this.expr("number", 1)}`, `${target.name} = near(${target.name} * ${this.expr("number", 1)})`, `${target.name} |= ${this.expr("number", 2)}`])};\n`;
      if (kind === "string") return `${pad}${target.name} = short(${this.chance(40) ? target.name + " + " : ""}${this.expr("string", 1)});\n`;
      if (kind === "number | undefined" && this.chance(40)) return `${pad}${target.name} ??= ${this.expr("number", 1)};\n`;
      return `${pad}${target.name} = ${this.wide(kind, this.expr(kind, 1))};\n`;
    }
    if (roll < 8) return `${pad}log(${this.expr("string")});\n`;
    if (roll < 9) {
      const list = this.known("number[]", false), one = this.known("Point", false);
      if (one !== undefined && this.chance(50)) return `${pad}${one.name}.${this.pick([`x = near(${this.expr("number", 1)})`, `y += 1`, `x++`, `tag = short(${this.expr("string", 1)})`, `next = null`])};\n`;
      if (list === undefined) return `${pad}log(${this.expr("string")});\n`;
      return `${pad}if (${list.name}.length < 12) ${list.name}.push(${this.expr("number", 1)}); else ${list.name}.pop();\n`;
    }
    if (roll < 12) return `${pad}if (${this.expr("boolean")}) {\n${nested(() => this.block(2, inLoop))}${pad}}${this.chance(60) ? ` else {\n${nested(() => this.block(2, inLoop))}${pad}}` : ""}\n`;
    if (roll < 14) {
      const name = this.fresh("i"), leave = this.chance(40) ? `${pad}  if (${this.expr("boolean", 1)}) ${this.pick(["break", "continue"])};\n` : "";
      return `${pad}for (let ${name} = 0; ${name} < ${String(1 + this.next(5))}; ${name}++) {\n${pad}  tick();\n${leave}${nested(() => this.inScope([{ name, kind: "number", fixed: true }], () => this.block(2, true)))}${pad}}\n`;
    }
    if (roll < 16) {
      const name = this.fresh("e"), kind = this.pick<Kind>(["number", "string", "Point"]), list: Kind = kind === "number" ? "number[]" : kind === "string" ? "string[]" : "Point[]";
      return `${pad}for (const ${name} of ${this.expr(list, 1)}) {\n${pad}  tick();\n${nested(() => this.inScope([{ name, kind, fixed: true }], () => this.block(2, true)))}${pad}}\n`;
    }
    if (roll < 17) return `${pad}switch (near(${this.expr("number", 1)})) {\n${pad}  case 0: ${this.pick(["", "log(\"zero\"); break;"])}\n${pad}  case 1: {\n${nested(() => this.block(1, false))}${pad}  break; }\n${pad}  default: {\n${nested(() => this.block(1, false))}${pad}  }\n${pad}}\n`;
    if (roll < 18) {
      const name = this.fresh("e");
      return `${pad}try {\n${nested(() => this.block(1, false))}${pad}  if (${this.expr("boolean", 1)}) throw new Error(${this.expr("string", 2)});\n${nested(() => this.block(1, false))}${pad}} catch (${name}) {\n${pad}  log(${name} instanceof Error ? "caught " + ${name}.message : "?");\n${pad}}${this.chance(50) ? ` finally {\n${nested(() => this.block(1, false))}${pad}}` : ""}\n`;
    }
    if (roll < 20) {
      const gives = this.pick(PLAIN), name = this.fresh("f"), parameter = this.fresh("p");
      const text = `${pad}const ${name} = (${parameter}: number): ${gives} => {\n${pad}  tick();\n${nested(() => this.inLambda([{ name: parameter, kind: "number", fixed: false }], () => this.statement(false) + `${pad}  return ${this.expr(gives, 1)};\n`))}${pad}};\n`;
      const kept = this.fresh("x"), first = this.expr("number", 2), second = this.expr("number", 2);
      this.declare(kept, gives, false);
      return `${text}${pad}let ${kept}: ${gives} = ${name}(${first});\n${pad}${kept} = ${gives === "string" ? `short(${name}(${second}))` : `${name}(${second})`};\n`;
    }
    if (roll < 21) {
      const map = this.fresh("m"), key = this.fresh("k");
      return `${pad}const ${map} = new Map<string, number>();\n${pad}for (const ${key} of ${this.expr("string[]", 1)}) ${map}.set(${key}, (${map}.get(${key}) ?? 0) + 1);\n${pad}${map}.set(${this.expr("string", 1)}, ${this.expr("number", 1)});\n${pad}for (const ${key} of ${map}.keys()) log(${key} + "=" + String(${map}.get(${key})));\n`;
    }
    const a = this.fresh("x"), b = this.fresh("x"), from = this.expr("Point", 1);
    this.declare(a, "number", true); this.declare(b, "string", true);
    return `${pad}const { x: ${a}, tag: ${b} } = whole(${from});\n`;
  }

  private moreStatement(pad: string, inLoop: boolean): string | undefined {
    const awaiting = (body: () => string): string => { const { awaits } = this; this.awaits = awaits && this.has("waiting"); const text = body(); this.awaits = awaits; return text; };
    const nested = (names: readonly Name[], count: number, loop = inLoop): string => { this.depth++; const text = this.inScope(names, () => this.block(count, loop)); this.depth--; return text; };
    const all: (() => string)[] = [], leave = (): string => this.chance(50) ? `if (${this.expr("boolean", 2)}) ${this.pick(["break", "continue"])};` : "";
    if (this.has("wide")) all.push(() => {
      const name = this.fresh("w"), parts = [`x: ${this.expr("number", 1)}`, `y: ${this.expr("number", 1)}`, `tag: ${this.anyText(this.expr("string", 1))}`, "next: null", `extra${String(this.next(3))}: ${this.expr(this.pick(PLAIN), 2)}`, `more: [${this.expr("number", 2)}]`];
      for (let i = parts.length - 1; i > 0; i--) { const j = this.next(i + 1), one = parts[i] ?? "", other = parts[j] ?? ""; parts[i] = other; parts[j] = one; }
      const text = `${pad}const ${name} = { ${parts.join(", ")} };\n`;
      this.declare(name, "Point", true);
      return text;
    });
    if (this.has("closures")) all.push(() => {
      const from = this.fresh("c"), name = this.fresh("f"), first = this.expr("number", 1), by = this.inLambda([{ name: from, kind: "number", fixed: false }], () => this.expr("number", 2));
      this.declare(name, "F", true); this.declare(from, "number", false);
      return `${pad}let ${from} = near(${first});\n${pad}const ${name}: F = () => { tick(); ${from} = near(${from} + ${by}); return ${from}; };\n`;
    }, () => {
      const list = this.fresh("l"), i = this.fresh("i"), j = this.fresh("j"), one = this.fresh("f"), start = this.expr("number", 2);
      return `${pad}const ${list}: F[] = [];\n${pad}for (let ${i} = 0; ${i} < ${String(2 + this.next(3))}; ${i}++) { let ${j} = near(${i} * ${start}); ${list}.push(() => { ${j}${this.pick(["++", " += 0.5", " += " + i])}; return near(${j} + ${i}); }); }\n${pad}for (const ${one} of ${list}) log(String(${one}()) + "/" + String(${one}()));\n`;
    });
    if (this.has("unions")) all.push(() => {
      const v = this.fresh("u"), text = `${pad}const ${v} = ${this.expr("Shape", 1)};\n${pad}switch (${v}.kind) {\n`;
      return `${text}${pad}  case "circle": {\n${nested([{ name: `${v}.r`, kind: "number", fixed: false }], 1, false)}${pad}  break; }\n${pad}  case "rect": {\n${nested([{ name: `${v}.w`, kind: "number", fixed: false }, { name: `${v}.h`, kind: "number", fixed: true }], 1, false)}${pad}  break; }\n${pad}  default: {\n${nested([{ name: `${v}.s`, kind: "string", fixed: false }], 1, false)}${pad}  }\n${pad}}\n`;
    }, () => {
      const v = this.fresh("u"), value = this.expr("number | string", 1);
      return `${pad}const ${v} = either(${value});\n${pad}if (typeof ${v} === "string") {\n${nested([{ name: v, kind: "string", fixed: true }], 1)}${pad}} else {\n${nested([{ name: v, kind: "number", fixed: true }], 1)}${pad}}\n`;
    });
    if (this.has("collections")) all.push(() => {
      const set = this.known("Set<number>", false), one = this.fresh("e");
      if (set === undefined) { const name = this.fresh("g"), text = `${pad}const ${name} = ${this.expr("Set<number>", 1)};\n`; this.declare(name, "Set<number>", true); return text; }
      return this.chance(50) ? `${pad}${set.name}.${this.pick(["add", "delete"])}(${this.expr("number", 1)});\n` : `${pad}for (const ${one} of ${set.name}) {\n${pad}  tick();\n${pad}  if (${one} ${this.pick(["<", ">"])} ${awaiting(() => this.expr("number", 2))}) ${set.name}.delete(${one});\n${awaiting(() => nested([{ name: one, kind: "number", fixed: true }], 1, true))}${pad}}\n`;
    }, () => {
      const map = this.known("Map<string, number>", false), key = this.fresh("k"), value = this.fresh("v");
      if (map === undefined) { const name = this.fresh("g"), text = `${pad}const ${name} = ${this.expr("Map<string, number>", 1)};\n`; this.declare(name, "Map<string, number>", true); return text; }
      return this.pick([() => `${pad}${map.name}.set(${this.expr("string", 1)}, near(${this.expr("number", 1)}));\n`, () => `${pad}${map.name}.delete(${this.expr("string", 1)});\n`,
        () => `${pad}${map.name}.forEach((${value}, ${key}) => { log(${key} + ":" + String(${value})); });\n`, () => `${pad}for (const ${value} of ${map.name}.values()) {\n${pad}  tick();\n${awaiting(() => nested([{ name: value, kind: "number", fixed: true }], 1, true))}${pad}}\n`])();
    });
    if (this.has("throws")) all.push(() => {
      const e = this.fresh("e"), i = this.fresh("i");
      return `${pad}for (let ${i} = 0; ${i} < 3; ${i}++) {\n${pad}  tick();\n${pad}  try {\n${nested([{ name: i, kind: "number", fixed: true }], 1, true)}${pad}    if (${i} === ${String(this.next(3))}) throw new Oops(${this.expr("string", 2)}, ${i});\n${pad}    ${leave()}\n${pad}  } catch (${e}) {\n${pad}    log("in " + said(${e}));\n${pad}    ${leave()}\n${pad}  } finally {\n${nested([], 1, true)}${pad}    log("out " + String(${i}));\n${pad}  }\n${pad}}\n`;
    }, () => {
      const f = this.fresh("f"), p = this.fresh("p"), e = this.fresh("e"), given = this.expr("number", 1), kept = this.fresh("x"), { depth } = this;
      this.depth = 3;
      const text = this.inLambda([{ name: p, kind: "number", fixed: false }], () => `${pad}const ${f} = (${p}: number): number => {\n${pad}  try {\n${this.inScope([], () => `${this.statement(false)}${pad}    if (${this.expr("boolean", 2)}) throw new Oops(${this.expr("string", 2)}, near(${p}));\n${pad}    return near(${this.expr("number", 1)});\n`)}${pad}  } catch (${e}) {\n${pad}    log(said(${e}));\n${pad}    ${this.chance(30) ? `throw ${e};` : `return near(${this.expr("number", 2)});`}\n${pad}  } finally {\n${pad}    ${p} = near(${p} + 1);\n${pad}    log("done " + String(${p}));\n${pad}  }\n${pad}};\n`);
      this.depth = depth;
      this.declare(kept, "number", false);
      return `${text}${pad}let ${kept} = 0;\n${pad}try { ${kept} = ${f}(${given}); } catch (${e}) { ${kept} = -1; log("again " + said(${e})); }\n`;
    });
    if (this.has("syntax")) all.push(() => {
      const label = this.fresh("z"), i = this.fresh("i"), j = this.fresh("j");
      return `${pad}${label}: for (let ${i} = 0; ${i} < 4; ${i}++) {\n${pad}  let ${j} = 0;\n${pad}  do {\n${pad}    tick();\n${pad}    ${j}++;\n${pad}    if (${this.expr("boolean", 2)}) ${this.pick(["break", "continue"])} ${label};\n${nested([{ name: i, kind: "number", fixed: true }, { name: j, kind: "number", fixed: true }], 1, true)}${pad}  } while (${j} < 3);\n${pad}}\n`;
    }, () => {
      const a = this.fresh("x"), b = this.fresh("x"), c = this.fresh("x"), list = this.expr("number[]", 1);
      const text = `${pad}const [${a} = ${this.expr("number", 2)}, , ${b} = 9, ...${c}] = nums(${list});\n`;
      this.declare(a, "number", true); this.declare(b, "number", true); this.declare(c, "number[]", true);
      return text;
    }, () => {
      const name = this.fresh("x"), gone = this.fresh("x"), p = this.fresh("p"), q = this.fresh("q"), list = this.expr("number[]", 1);
      const text = `${pad}const ${name}: number[] = ${list}.slice().sort((${p}, ${q}) => near(${p}) - near(${q}));\n${pad}const ${gone} = ${name}.splice(${String(this.next(3))}, ${String(this.next(3))}, ${this.expr("number", 1)});\n`;
      this.declare(name, "number[]", true); this.declare(gone, "number[]", true);
      return text;
    }, () => {
      const text = `${pad}switch (short(${this.expr("string", 1)})) {\n${pad}  case "a": case "abc":\n${pad}    log("first");\n${pad}  case ${this.pick(['"x"', '"10"', '""'])}: {\n${nested([], 1, false)}${pad}  break; }\n${pad}  default:\n${pad}    log("other");\n${pad}}\n`;
      return text;
    });
    if (this.has("memory")) all.push(() => {
      const kept = this.fresh("x"), i = this.fresh("i"), p = this.fresh("p"), text = this.expr("string", 2), x = this.expr("number", 2);
      const lines = `${pad}const ${kept}: Point[] = [], ${i}Of = many(${String(this.depth === 0 && !inLoop ? 4000 : 60)});\n${pad}for (let ${i} = 0; ${i} < ${i}Of; ${i}++) {\n${pad}  const ${p} = point(${i} + 0.5, near(${x}), "m" + String(${i}), ${i} % 3 === 0 ? pointAt(${kept}, ${i}) : null);\n${pad}  ${p}.next = ${i} % 5 === 0 ? null : ${p}.next;\n${pad}  if (${i} % 7 === 0) ${kept}.push({ ...${p}, tag: short(${p}.tag + ${text}), next: null });\n${pad}  if (${kept}.length > 6) ${kept}.shift();\n${pad}}\n`;
      this.declare(kept, "Point[]", true);
      return lines;
    });
    if (this.awaits) all.push(() => {
      const e = this.fresh("e"), kept = this.fresh("x"), text = `${pad}let ${kept} = 0;\n${pad}try {\n${nested([], 1)}${pad}  ${kept} = await broken(${this.expr("string", 1)}, Math.trunc(near(${this.expr("number", 1)})) % 3);\n${pad}} catch (${e}) {\n${pad}  log("late " + said(${e}));\n${nested([], 1)}${pad}} finally {\n${pad}  log("after " + String(${kept}));\n${pad}}\n`;
      this.declare(kept, "number", false);
      return text;
    }, () => {
      const [a, b] = [this.fresh("x"), this.fresh("x")], text = `${pad}const [${a}, ${b}] = await Promise.all([later(${this.expr("number", 1)}), later(${this.expr("string", 1)})]);\n`;
      this.declare(a, "number", true); this.declare(b, "string", true);
      return text;
    }, () => {
      const one = this.fresh("e"), f = this.fresh("f"), p = this.fresh("p"), list = this.expr("number[]", 1), { awaits } = this, body = this.inScope([{ name: p, kind: "number", fixed: true }], () => this.expr("number", 1));
      this.awaits = awaits;
      return `${pad}const ${f} = async (${p}: number): Promise<number> => { tick(); await null; return near(${body}); };\n${pad}for (const ${one} of await Promise.all(${list}.map(${f}))) log(String(${one}));\n`;
    });
    return all.length === 0 ? undefined : this.pick(all)();
  }

  /** Fields, getters and methods in any order; the same names in every class, with other kinds and in other places. */
  private class(index: number): string {
    const name: ClassName = `K${index}`, base = this.classes.length > 0 && this.chance(65) ? this.classes[this.classes.length - 1] : undefined;
    const above = base === undefined ? [] : this.membersOf(base.name), log = `const log = (line: string): void => { if (steps < 400) console.log("${name} " + line); };`;
    const start: Member[] = [{ name: "id", kind: "number", what: "field", takes: [], rank: 0, fixed: true }], own: Member[] = base === undefined ? [...start] : [], kinds: Kind[] = [...HELD, ...this.classes.map((one): Kind => `${one.name} | null`)];
    const made: { readonly member: Member; readonly again: Member | undefined }[] = [];
    const add = (what: Member["what"], called: string, rank: number): void => {
      const again = above.find((one) => one.name === called);
      if (again !== undefined && (again.what !== what || this.chance(40))) return;
      made.push({ again, member: { name: called, what, rank, fixed: false, kind: again?.kind ?? this.pick(what === "field" ? kinds : PLAIN), takes: again?.takes ?? (what === "method" ? [this.pick(HELD), this.pick(PLAIN)].slice(this.next(3)) : []) } });
    };
    for (const letter of ["a", "b", "c", "d", "e"].slice(this.next(3))) add("field", base === undefined || this.chance(20) ? letter : `${letter}${String(index)}`, 0);
    for (let i = 0; i < 2; i++) add("getter", `g${String(i)}`, 1 + i);
    for (let i = 0; i < 3; i++) add("method", `m${String(i)}`, 3 + i);
    for (let i = made.length - 1; i > 0; i--) { const j = this.next(i + 1), one = made[i], other = made[j]; if (one !== undefined && other !== undefined) { made[i] = other; made[j] = one; } }
    const all = (): Member[] => [...own, ...above.filter((one) => !own.some((other) => other.name === one.name))], names = (members: readonly Member[]): Name[] => members.filter((one) => one.what !== "method").map((one) => ({ name: `this.${one.name}`, kind: one.kind, fixed: one.fixed || one.what === "getter" }));
    let text = `class ${name}${base === undefined ? "" : ` extends ${base.name}`} {\n`, statics = false;
    const fields = made.filter((one) => one.member.what === "field"), written = new Map<string, string>();
    // What a field starts with may use those written before it.
    const before: Member[] = [...above];
    this.rank = 0;
    for (const { member } of fields) { written.set(member.name, this.inScope(names(before.filter((one) => one.rank === 0 && one.name !== "id" && (written.has(one.name) || !fields.some((other) => other.member.name === one.name)))), () => this.wide(member.kind, this.expr(member.kind, 2)))); before.push(member); }
    for (const { member } of made) own.push(member);
    const begin = base === undefined ? `  constructor(readonly id: number, start: string) { made++; ${this.chance(50) ? "this.first = start; " : ""}}\n  first = "f";\n` : this.chance(50) ? `  constructor(id: number, start: string) { super(near(id + 1), start + "${name}"); this.last = start.length; }\n  last = 0;\n` : "";
    if (base !== undefined || this.chance(70)) text += begin; else { text += begin; }
    for (const { member, again } of made) {
      const over = again === undefined ? "" : "override ";
      if (member.what === "field") { text += `  ${over}${member.name}: ${member.kind} = ${written.get(member.name) ?? this.literal(member.kind)};\n`; continue; }
      const kept = this.helpers, params = member.takes.map((kind): Name => ({ name: this.fresh("p"), kind, fixed: false }));
      this.rank = member.rank;
      this.helpers = all().filter((one) => one.what === "method" && one.rank < member.rank).map((one) => ({ name: `this.${one.name}`, takes: one.takes, gives: one.kind }));
      if (again !== undefined && member.what === "method") this.helpers.push({ name: `super.${member.name}`, takes: member.takes, gives: member.kind });
      const seen = names(all().filter((one) => one.rank < member.rank));
      if (again !== undefined && member.what === "getter") seen.push({ name: `super.${member.name}`, kind: member.kind, fixed: true });
      this.depth = 1;
      const body = this.inScope([...seen, ...params], () => member.what === "getter" ? `return ${this.expr(member.kind, 1)};` : `\n    tick();\n    ${log}\n${this.statement(false)}${this.chance(50) ? this.statement(false) : ""}    return ${this.expr(member.kind, 1)};\n `);
      this.depth = 0;
      this.helpers = kept;
      text += member.what === "getter" ? `  ${over}get ${member.name}(): ${member.kind} { ${body} }\n` : `  ${over}${member.name}(${params.map((one) => `${one.name}: ${one.kind}`).join(", ")}): ${member.kind} {${body} }\n`;
      if (!statics && this.chance(30)) { statics = true; text += `  static of(value: number): ${name} { return new ${name}(value, "s"); }\n`; }
    }
    this.rank = Infinity;
    const shown = own.filter((one) => one.what !== "method").map((one) => `"${one.name}=" + ${this.show(`this.${one.name}`, one.kind)}`);
    text += `  ${base === undefined ? "" : "override "}show(): string { return ${[base === undefined ? `"${name}(" + this.first` : `super.show() + "${name}"`, ...shown].join(' + " " + ')} + ")"; }\n}\n`;
    this.classes.push({ name, base, members: own });
    return `${text}function maybe${name}(value: ${name} | null): ${name} | null { return value; }\nfunction no${name}(): ${name} | null { return null; }\n`;
  }

  program(functions: number): string {
    let text = HEAD;
    if (this.has("classes")) { text += "let made = 0;\n"; for (let index = 0; index < 3; index++) text += this.class(index); }
    const slow: Helper[] = [], waiting = this.has("async") ? 2 : 0;
    for (let index = 0; index < functions; index++) {
      const own = index >= functions - waiting, all = this.kinds(), takes = [this.pick(all), this.pick(all)], gives = this.pick(all), name = `fn${String(index)}`;
      const parameters = takes.map((kind): Name => ({ name: this.fresh("p"), kind, fixed: false }));
      this.awaits = own;
      const body = this.inScope(parameters, () => {
        let lines = "";
        for (let i = 0; i < 6; i++) lines += this.statement(false);
        for (const one of this.scopes[this.scopes.length - 1] ?? []) lines += `  log("${one.name}=" + ${this.show(one.name, one.kind)});\n`;
        return `${lines}  return ${this.expr(gives, 1)};\n`;
      });
      this.awaits = false;
      text += `${own ? "async " : ""}function ${name}(${parameters.map((one) => `${one.name}: ${one.kind}`).join(", ")}): ${own ? `Promise<${gives}>` : gives} {\n  tick();\n  const log = (line: string): void => { if (steps < 400) console.log("${name} " + line); };\n${body}}\n`;
      (own ? slow : this.helpers).push({ name, takes, gives });
    }
    const call = (helper: Helper, wait: string): string => {
      const result = this.fresh("r");
      return `steps = 0;\ntry { const ${result} = ${wait}${helper.name}(${helper.takes.map((kind) => this.literal(kind)).join(", ")}); console.log("${helper.name} -> " + ${this.show(result, helper.gives)}); } catch (error) { console.log("${helper.name} threw " + said(error)); }\n`;
    };
    for (const helper of this.helpers) text += call(helper, "");
    const end = `console.log("end " + String(Counter.made)${this.has("classes") ? ' + " " + String(made)' : ""});`;
    return slow.length === 0 ? `${text}${end}\n` : `${text}async function run(): Promise<void> {\n${slow.map((one) => call(one, "await ")).join("")}${end}\n}\nrun().catch((error: unknown) => { console.log("run threw " + said(error)); });\n`;
  }
}

export function generate(seed: number, functions = 6, without: readonly Feature[] = OPEN): string {
  return new Generator(seed, without).program(functions).replace("let steps = 0;", `console.log("program s${String(seed)}");\nlet steps = 0;`);
}
if (import.meta.main) console.log(generate(Number(process.argv[2] ?? 1), Number(process.argv[3] ?? 6)));
