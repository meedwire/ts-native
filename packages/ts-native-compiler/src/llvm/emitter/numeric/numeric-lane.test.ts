// See `../README.md` for maintenance contracts and parity rules.
// The numeric lane is an optimisation: every program prints the same with it and without it, and the loops it
// covers carry neither tags nor frame slots.
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compileToAssembly } from "../../../index.ts";
import { scratchFolder } from "../../../pipeline/cache-root.ts";
import { build, HOST_ARM64, instructions, sameWithAndWithout } from "./with-and-without.ts";

// Each test compiles its program twice.
setDefaultTimeout(180_000);
const PRELUDE = `
import "native:string";
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { usize } from "native:ffi";
import { mem } from "native:mem";
const zeroed = foreign.lib("c").fn<(count: usize, size: usize) => usize>("calloc");
const area = zeroed(4096, 8);
function show(name: string, v: number): void { console.log(name + " " + String(v) + " " + String(1 / v)); }
`;

describe.if(HOST_ARM64)("numeric lane", () => {
  test("a loop over a table has no tags, no frame slots and no calls", () => {
    const on = sameWithAndWithout(`${PRELUDE}
function at(i: number): number { return area + i * 32; }
function fill(count: number): void {
  for (let i = 0; i < count; i++) { const n = at(i); mem.writeI32(n, 0, i); mem.writeI32(n, 4, i * 3 - 1); }
}
function total(count: number): number {
  let best = 0;
  for (let i = 0; i < count; i++) { const v = mem.readI32(at(i), 4); if (v > best) best = v; }
  return best;
}
fill(100);
show("total", total(100));
`);
    const loop = instructions(on.assembly, "__ntsc_num_total");
    expect(loop.length).toBeGreaterThan(0);
    expect(loop.length).toBeLessThanOrEqual(16);
    expect(loop.filter((line) => /^bl |sp|x29/.test(line))).toEqual([]);
  });

  test("a table reserved through a function is as good as one reserved directly", () => {
    const on = sameWithAndWithout(`${PRELUDE}
function reserve(bytes: number): number { return zeroed(bytes, 1); }
const table = reserve(4096);
function fill(count: number): number {
  for (let i = 0; i < count; i++) mem.writeI32(table + i * 4, 0, i);
  return mem.readI32(table + (count - 1) * 4, 0);
}
show("last", fill(100));
`);
    const body = instructions(on.assembly, "__ntsc_num_fill");
    expect(body.length).toBeGreaterThan(0);
    expect(body.filter((line) => /^bl /.test(line))).toEqual([]);
  });

  test("the size of a word, a range of memory and what C returns do not take a function out", () => {
    const on = sameWithAndWithout(`${PRELUDE}
const libc = foreign.lib("c"), give = libc.fn<(address: usize) => void>("free");
function twice(from: number, count: number): number {
  const word = mem.wordBytes(), to = zeroed(count * 2, word);
  mem.copy(to, from, count * word);
  mem.copy(to + count * word, from, count * word);
  mem.fill(to, 0, word);
  let sum = 0;
  for (let i = 0; i < count * 2; i++) sum += mem.readUsize(to, i * word);
  give(to);
  return sum;
}
for (let i = 0; i < 5; i++) mem.writeUsize(area, i * mem.wordBytes(), i + 7);
show("twice", twice(area, 5));
`);
    expect(on.output).toBe("twice 83 " + 1 / 83 + "\nexit 0");
    const body = instructions(on.assembly, "__ntsc_num_twice");
    expect(body.filter((line) => /^bl .*memcpy|^bl .*memset/.test(line))).toHaveLength(3);
    expect(body.filter((line) => /^bl .*(?:mem_copy|mem_fill|word_bytes)/.test(line))).toEqual([]);
  });

  test("the keys that a program adds to its objects are found and added without Values", () => {
    const on = sameWithAndWithout(`
import "native:array";
import "native:object";
import "native:string";
import { console } from "native:console";
import { JSON } from "native:json";
const items: string[] = [];
for (let i = 0; i < 300; i++) items.push("key" + String(i % 130));
let total = 0;
for (let turn = 0; turn < 40; turn++) {
  const groups = Object.groupBy(items, (item: string) => item);
  for (const [name, list] of Object.entries(groups)) total += name.length + (list === undefined ? 0 : list.length);
}
const few = Object.groupBy(["a", "", "é", "a"], (item: string) => item);
console.log(total, Object.keys(few).join("|"), few.a?.length, JSON.stringify(few));
`);
    expect(on.output).toBe(`${40 * (300 + 10 * 4 + 90 * 5 + 30 * 6)} a||é 2 {"a":["a","a"],"":[""],"é":["é"]}\nexit 0`);
    for (const name of ["add_key", "key_find", "key_store", "new_descriptor", "grow_externals", "give_back"]) {
      expect(instructions(on.assembly, `__ntsc_num___ntsc_expando_${name}`).length).toBeGreaterThan(0);
    }
    expect(on.assembly).not.toMatch(/^_+ntsc_expando_(?:add_key|new_descriptor|grow_externals)__value:/m);
  });

  test("numbers keep the double semantics", () => {
    const on = sameWithAndWithout(`${PRELUDE}
function grow(start: number, times: number): number { let v = start; for (let i = 0; i < times; i++) v = v * 3 + 1; return v; }
function sum(times: number, step: number): number { let v = 0; for (let i = 0; i < times; i++) v += step; return v; }
function product(a: number, b: number): number { return a * b; }
function rest(a: number, b: number): number { return a % b; }
function quotient(a: number, b: number): number { return a / b; }
function whole(a: number, b: number): number { return (a / b) | 0; }
function bits(a: number, b: number): number { return ((a & b) ^ (a | 5)) + (a << 3) + (a >> 2) + (a >>> 1) + ~b; }
function shifts(a: number, b: number): number { return (a << b) + (a >> b) + (a >>> b); }
function floors(a: number): number { return Math.floor(a) + Math.ceil(a) * 3 + Math.min(a, 2) + Math.max(a, -2); }
function negate(a: number): number { return -a; }
function pick(a: number, b: number): number { return a < b ? a : b; }
function order(a: number, b: number): number {
  return (a < b ? 1 : 0) + (a <= b ? 2 : 0) + (a > b ? 4 : 0) + (a >= b ? 8 : 0) + (a === b ? 16 : 0) + (a !== b ? 32 : 0) + (!(a < b) ? 64 : 0);
}
const values = [0, -0, 1, -1, 2, 7, -7, 0.5, -0.5, 1.5, 31, 32, 33, 255, 65535, 2147483647, -2147483648, 2147483648, 4294967295, 4294967296, 4294967297,
  -4294967297, 1099511627776, 140737488355327, 140737488355328, -140737488355329, 4503599627370496, 9007199254740991, 9007199254740992, -9007199254740992,
  1e19, -1e19, 1.5e300, 5e-324, 0 / 0, 1 / 0, -1 / 0];
for (const a of values) {
  show("negate", negate(a)); show("floors", floors(a)); show("grow", grow(a, 40)); show("sum", sum(5, a));
  for (const b of values) {
    show("product", product(a, b)); show("rest", rest(a, b)); show("quotient", quotient(a, b)); show("whole", whole(a, b));
    show("bits", bits(a, b)); show("shifts", shifts(a, b)); show("pick", pick(a, b)); show("order", order(a, b));
  }
}
`);
    for (const name of ["grow", "whole", "bits", "order", "floors"]) expect(instructions(on.assembly, `__ntsc_num_${name}`).length).toBeGreaterThan(0);
  });

  test("both versions of `x++` and of the 32-bit conversion follow the language", () => {
    const on = sameWithAndWithout(`${PRELUDE}
function next(p: number): number { p++; return p; }
function previous(p: number): number { return p-- * 100 + p; }
function word(p: number): number { return (p | 0) + (p >>> 0); }
function wide(a: number): number { return ${Array.from({ length: 40 }, (_, i) => `a + ${i}`).join(" + ")}; }
for (const v of [1.75, -0.5, 1e300, 3, -0]) { show("next", next(v)); show("previous", previous(v)); }
for (const v of [1e19, -1e19, 3e25, 1.5e300]) show("word", word(v));
show("wide", wide(1));
`);
    const values = on.output.split("\n").map((line) => line.split(" ").slice(0, 2).join(" "));
    expect(values.slice(0, 10)).toEqual(["next 2.75", "previous 175.75", "next 0.5", "previous -51.5", "next 1e+300", "previous 1.01e+302", "next 4", "previous 302", "next 1", "previous -1"]);
    expect(values.slice(10, 14)).toEqual([1e19, -1e19, 3e25, 1.5e300].map((v) => `word ${(v | 0) + (v >>> 0)}`));
    expect(values[14]).toBe("wide 820");
  });

  test("control flow, recursion and shared counters", () => {
    sameWithAndWithout(`${PRELUDE}
let calls = 0;
function fib(n: number): number { calls += 1; return n < 2 ? n : fib(n - 1) + fib(n - 2); }
function nested(n: number): number {
  let found = 0;
  outer: for (let i = 0; i < n; i++) {
    let j = i;
    while (true) { j -= 1; if (j < 0) continue outer; if ((i * j) % 7 === 3) { found += i * 100 + j; break; } if (found > 100000) break outer; }
    do { found++; j++; } while (j < 3);
  }
  return found;
}
function many(a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number): number {
  let r = a; const k = b - c, l = d * e, m = f + g, n = h % 10, o = i | 1, p = k + l, q = m - n, s = o * 2, t = p + q, u = s - t, v = u + k, w = v + l, x = w + m, y = x + n, z = y + o;
  for (let j = 0; j < 4; j++) r += k * l + m * n + o * p + q * s + t * u + v * w + x * y + z + fib(j) + a + b + c + d + e + f + g + h + i;
  return r;
}
function early(flag: boolean, n: number): boolean { if (flag) return n > 3; for (let i = 0; i < n; i++) if (i === 5) return true; return false; }
show("fib", fib(15)); show("calls", calls); show("nested", nested(60)); show("many", many(1, 2, 3, 4, 5, 6, 7, 8, 9)); show("many", many(0.5, 2, 3, 4, 5, 6, 7, 8, -9));
console.log(String(early(true, 4)) + String(early(true, 3)) + String(early(false, 6)) + String(early(false, 5)));
`);
  });

  test("memory of every width, addresses above 32 bits and fractions", () => {
    sameWithAndWithout(`${PRELUDE}
function widths(p: number, v: number): number {
  mem.writeI32(p, 0, v); mem.writeU32(p, 4, v); mem.writeI16(p, 8, v); mem.writeU16(p, 10, v); mem.writeI8(p, 12, v); mem.writeU8(p, 13, v); mem.writeUsize(p, 16, v);
  mem.writeF64(p, 24, v / 3); mem.writeF32(p, 32, v / 3);
  let sum = 0;
  for (let i = 0; i < 2; i++) sum += mem.readI32(p, 0) + mem.readU32(p, i * 4) + mem.readI16(p, 8 + i * 2) + mem.readU16(p, 10) + mem.readI8(p, 12 + i) + mem.readU8(p, 13) + mem.readUsize(p, 16) + mem.readF64(p, 24) + mem.readF32(p, 32);
  return sum;
}
for (const v of [0, 1, 200, 40000, 70000, 3000000000]) show("widths", widths(area + 640, v));
`);
  });

  test("strings and arrays of strings, in and out of range", () => {
    sameWithAndWithout(`${PRELUDE}
function hash(text: string): number { let h = 17; const n = text.byteLength; for (let i = 0; i < n; i++) h = (h * 31 + text.byteAt(i)) | 0; return h; }
function past(text: string): number { return text.byteAt(3) + text.byteAt(4); }
function masked(text: string, i: number): number { return (text.byteAt(i) & 63) | 64; }
function all(texts: string[]): number { let sum = 0; for (let i = 0; i < texts.length; i++) sum += hash(texts[i]!); return sum; }
show("hash", hash("abc")); show("hash", hash("ação €")); show("past", past("abcd")); show("past", past("abcde")); show("masked", masked("abc", 1)); show("masked", masked("abc", 9)); show("masked", masked("abc", -1));
show("all", all(["a", "", "é", "long enough to live in the heap"]));
const missing: string[] = [];
function first(texts: string[]): number { return hash(texts[0]!); }
try { show("first", first(missing)); } catch (error) { console.log("threw " + String(error)); }
`);
  });

  test("a wrong guess about a parameter runs the general version", () => {
    sameWithAndWithout(`${PRELUDE}
function read(p: number, i: number): number { return mem.readI32(p, i * 4) + i; }
mem.writeI32(area, 0, 5); mem.writeI32(area, 4, 6);
show("read", read(area, 1)); show("read", read(area, 0));
function step(i: number): number { return (i & 3) + i; }
show("step", step(2.5)); show("step", step(-0)); show("step", step(1e300)); show("step", step(0 / 0)); show("step", step(9007199254740991));
`);
  });

  test("an integer write cuts a fraction and -0, which are numbers in the heap", () => {
    const { output } = sameWithAndWithout(`${PRELUDE}
function put(x: number, off: number): void { mem.writeI32(area, off, -x); mem.writeU8(area, 8, x + 0.5); mem.writeU16(area, 10, -x); mem.writeU32(area, 12, x * 1.5); }
for (const x of [0, 7]) { put(x, 0); console.log([mem.readI32(area, 0), mem.readU8(area, 8), mem.readU16(area, 10), mem.readU32(area, 12)].join(" ")); }
for (const off of [0]) mem.writeI32(area, -off, 5);
console.log(String(mem.readI32(area, 0)));
`);
    expect(output.trim().split("\n")).toEqual(["0 0 0 0", "-7 7 65529 10", "5", "exit 0"]);
  });

  test("a function outside the lane does not take its callers out of it", () => {
    const on = sameWithAndWithout(`${PRELUDE}
interface Note { readonly name: string; count: number }
let draft = false;
let title = "none";
let last: Note | null = null;
const seen: string[] = [];
function note(x: number, name: string, wide: boolean): void { seen.push(name + ":" + String(x) + ":" + String(wide)); last = { name, count: x }; }
function half(x: number): number { const all = [x / 2]; return all[0]!; }
function odd(x: number): boolean { return [1, 3, 5].includes(x); }
function nine(a: number, b: number, c: string, d: number, e: number, f: number, g: number, h: string, i: number, j: boolean): number { seen.push(c + h + String(j)); return a + b * 2 + d * 3 + e * 4 + f * 5 + g * 6 + i * 7; }
function countOf(n: Note | null): number { return n === null ? -1 : n.count; }
function walk(from: number, end: number, name: string): number {
  let total = 0;
  for (let i = from; i < end; i++) {
    const at = area + i * 8;
    mem.writeI32(at, 0, i * 3);
    if (draft) { note(i, name, i > 4); draft = false; } else if (odd(i)) { draft = !draft; title = name; }
    total += half(mem.readI32(at, 0)) + nine(i, 0.5, "a", i + 1, i / 4, -i, 2, title, 9, draft);
    if (last !== null) total += countOf(last);
    if (total) total += 1;
  }
  return total;
}
show("walk", walk(0, 9, "x")); show("walk", walk(2.5, 9, "y"));
console.log(seen.join(" ") + " " + title + " " + String(draft) + " " + String(countOf(last)));
`);
    const body = instructions(on.assembly, "__ntsc_num_walk");
    expect(body.length).toBeGreaterThan(0);
    // Numbers are only tested for a tag where one comes back from outside.
    expect(body.filter((line) => /^bl .*(_runtime|value_to)/.test(line))).toEqual([]);
  });

  test("a throw from outside passes through the lane, and the collector sees what waits there", () => {
    const source = `${PRELUDE}
const kept: string[] = [];
function fail(i: number, name: string): number { const text = name + String(i); if (i === 7) throw new Error(text); kept.push(text); return text.length + 0.5; }
function run(count: number, name: string): number { let sum = 0; for (let i = 0; i < count; i++) sum += fail(i, name) * i + name.byteLength; return sum; }
function guarded(count: number): number {
  const a = count * 3, b = count - 1, c = count ^ 5; let out = 0;
  try { out = run(count, "part " + String(count)); } catch (error) { out = -1; console.log(error instanceof Error ? error.message : "?"); }
  return out + a * 100 + b * 10 + c;
}
for (const n of [3, 7, 8, 20]) show("guarded", guarded(n));
console.log(kept.join("|"));
`;
    const plain = sameWithAndWithout(source);
    expect(instructions(plain.assembly, "__ntsc_num_run").length).toBeGreaterThan(0);
    expect(build(source, { NTSC_NUM_LANE: "1", NTSC_GC_STRESS: "7" }).output).toBe(plain.output);
  });

  test("the collector sees what the lane holds", () => {
    const source = `${PRELUDE}
let seen = 0.5;
function hash(text: string): number { let h = 17; for (let i = 0; i < text.byteLength; i++) { h = (h * 31 + text.byteAt(i)) | 0; seen += 0.25; } return h; }
function all(texts: string[]): number { let sum = 0; for (let i = 0; i < texts.length; i++) { sum += hash(texts[i]!); seen += 0.5; } return sum; }
const texts: string[] = [];
for (let i = 0; i < 40; i++) texts.push("text " + String(i * 7919));
for (let i = 0; i < 5; i++) show("all", all(texts));
show("seen", seen);
`;
    const plain = sameWithAndWithout(source);
    expect(build(source, { NTSC_NUM_LANE: "1", NTSC_GC_STRESS: "7" }).output).toBe(plain.output);
  });

  test("a pointer of C is the number its type says", () => {
    // The address `malloc` gives is a number, and the null pointer that `strchr` gives is 0 (KNOWN_ISSUES §412).
    const on = sameWithAndWithout(`
import "native:string";
import { console } from "native:console";
import { foreign, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";
const libc = foreign.lib("c"), make = libc.fn<(size: usize) => ptr>("malloc"), find = libc.fn<(text: ptr, code: usize) => ptr>("strchr");
class Box { at: ptr; constructor(at: ptr) { this.at = at; } get(): ptr { return this.at; } }
const area = make(64);
let current: ptr = make(64), nothing: ptr = 0;
const word = mem.addr(area), second = mem.addr(current);
mem.fill(area, 0, 64);
nothing = find(area, 77);
const list: ptr[] = [area, current], box = new Box(area), later = (): ptr => current;
function wrap(size: number): ptr { const address = make(size); return address; }
function same(): ptr { return current; }
function pick(first: boolean): ptr { return first ? area : current; }
function missing(): ptr { return nothing; }
function missingCall(): ptr { return find(area, 77); }
function item(i: number): ptr { return list[i]; }
function field(): ptr { return box.get(); }
function called(): ptr { return later(); }
function sum(count: number): number { const p = wrap(16); mem.writeU8(p, 0, count); let total = 0; for (let i = 0; i < count; i++) total += mem.readU8(p, 0); return total; }
console.log("null " + String(missing() === 0) + " " + String(missingCall() === 0) + " " + String(nothing === 0));
console.log("same " + String(mem.addr(same()) - second) + " " + String(mem.addr(pick(true)) - word) + " " + String(mem.addr(pick(false)) - second));
console.log("held " + String(mem.addr(item(1)) - second) + " " + String(mem.addr(field()) - word) + " " + String(mem.addr(called()) - second));
console.log("sum " + String(sum(5)));
`);
    expect(on.output).toBe("null true true true\nsame 0 0 0\nheld 0 0 0\nsum 25\nexit 0");
  });

  test("a constant keeps its mark when the marked word is larger than a double holds", () => {
    const on = sameWithAndWithout(`${PRELUDE}
function whole(value: number, least: number, most: number): number {
  if (!(value >= least && value <= most)) throw new RangeError(value + " is not from " + least + " to " + most);
  return value;
}
function said(work: () => void): string {
  try { work(); } catch (error) { return error instanceof Error ? error.message : "?"; }
  return "nothing";
}
console.log(said(() => { whole(-1, 0, 9007199254740991); }));
console.log(said(() => { whole(1, -9007199254740991, -1125899906842625); }));
console.log(said(() => { whole(1, 1125899906842623, 1125899906842624); }));
`);
    expect(on.output).toBe("-1 is not from 0 to 9007199254740991\n1 is not from -9007199254740991 to -1125899906842625\n1 is not from 1125899906842623 to 1125899906842624\nexit 0");
  });

  test("a word that a double does not hold goes to the general version", () => {
    // An address with a mark in the high byte, as Android gives: the type says `number`, and only passing it on is no use as an address.
    const on = sameWithAndWithout(`
import "native:string";
import { console } from "native:console";
import { foreign, type usize } from "native:ffi";
import { mem } from "native:mem";
const libc = foreign.lib("c"), make = libc.fn<(size: usize) => usize>("malloc"), area = make(16);
let last = 0;
function keep(word: usize, at: number): void { try { mem.writeUsize(area, at, word); } catch (error) { console.log("never"); } }
function pass(word: usize): void { if (last !== 0) return; keep(word, 8); }
for (const [low, high] of [[0x6dba91c9, 0x0400006d], [0x6dba91c9, 0x6d], [0x6dba91c9, 0xf400006d]]) {
  mem.writeU32(area, 0, low); mem.writeU32(area, 4, high);
  pass(mem.readUsize(area, 0));
  console.log(String(mem.readU32(area, 8) === low) + " " + String(mem.readU32(area, 12) === high));
}
`);
    expect(on.output).toBe("true true\ntrue true\ntrue true\nexit 0");
    expect(on.assembly).toContain("__ntsc_num_pass:");
  });

  // `held` takes an address of more than 61 bits where no name follows it, and `put` is called where nobody names it.
  const ANYWHERE = `${PRELUDE}
import type { i32, ptr, utf8 } from "native:ffi";
const word = foreign.lib("c").fn<(text: utf8, end: ptr, base: i32) => ptr>("strtoull");
const held: number[] = [];
held.push(word("b400007a12345678", 0, 16));
let current = 0, calls = "";
function put(v: number): void { current = v; }
const puts = [put];
`;
  test("an address put where no name follows it does not take out the functions of numbers", () => {
    const on = sameWithAndWithout(`${ANYWHERE}
let at = 0;
class Table {
  fill(out: number, count: number): number { at = out; for (let i = 0; i < count; i++) add(i); return at; }
}
function add(i: number): void { if (at === area + 80) at = area; mem.writeI32(at, 0, i * 3); at = at + 8; }
function last(count: number): number { let sum = 0; for (let i = 0; i < count; i++) sum += mem.readI32(area, i * 8); return sum; }
const tables = [new Table()];
for (const table of tables) show("end", table.fill(area, 15) - area);
show("sum", last(10));
`);
    expect(on.output).toContain("end 40 ");
    const add = instructions(on.assembly, "__ntsc_num_add");
    expect(add.length).toBeGreaterThan(0);
    // No call but for what does not happen here: an address, and a number that is not a small integer.
    expect(add.filter((line) => /^bl (?!_ntsc_value_to_double|_ntsc_number_from_f64)/.test(line))).toEqual([]);
  });

  test("a function of numbers goes to the general version while a variable it reads has an address", () => {
    const on = sameWithAndWithout(`${ANYWHERE}
function free(n: number): number { return current === 0 ? n : n + 100; }
function again(): void { current = held[0]!; calls += "x"; }
function after(n: number): number { again(); return current === 0 ? n : n + 100; }
show("none", free(1));
puts[0]!(held[0]!);
show("address", free(2));
puts[0]!(7);
show("number", free(3));
puts[0]!(0.5);
show("fraction", free(4));
puts[0]!(0);
show("zero", free(5));
show("inside", after(6));
console.log(calls);
`);
    expect(on.output).toMatch(/^none 1 .*\naddress 102 .*\nnumber 103 .*\nfraction 104 .*\nzero 5 .*\ninside 106 .*\nx\nexit 0$/);
    expect(instructions(on.assembly, "__ntsc_num_free").length).toBeGreaterThan(0);
  });

  test("an address that arrives in the middle of a function of numbers ends the program, and is never read as a number", () => {
    const source = `${ANYWHERE}
function call(): void { calls += "x"; puts[0]!(held[0]!); }
function after(n: number): number { call(); return current * 2 + n; }
console.log("before");
show("after", after(1));
`;
    for (const arch of ["arm64", "x86_64"] as const) for (const lane of ["0", "1"]) expect(build(source, { NTSC_NUM_LANE: lane }, {}, arch).output).toMatch(/^before\nexit (?!0)/);
  });

  test("a function of the runtime that says its parameters are machine numbers has no general version", () => {
    const source = `
import { console } from "native:console";
import { foreign, type f64, type i32, type usize } from "native:ffi";
import { mem } from "native:mem";
const libc = foreign.lib("c"), make = libc.fn<(size: usize) => usize>("malloc"), area = make(64);
function __ntsc_probe_sum(at: usize, count: i32, start: f64): number { let sum = start; for (let i = 0; i < count; i++) sum += mem.readF64(at, i * 8); return sum; }
function __ntsc_probe_loose(at: number, count: number): number { let sum = 0; for (let i = 0; i < count; i++) sum += mem.readF64(at, i * 8); return sum; }
for (let i = 0; i < 8; i++) mem.writeF64(area, i * 8, i + 1);
// -0 is a number of the heap: the entry makes it a word, for a parameter that is one.
const counts: number[] = [4, -0, 12 / 4, 0.5 + 1.5];
for (const count of counts) console.log(__ntsc_probe_sum(area, count, 0.5), __ntsc_probe_sum(area, count, NaN), __ntsc_probe_sum(area, count, -Infinity), __ntsc_probe_loose(area, count));
`;
    const on = sameWithAndWithout(source);
    expect(on.output).toBe("10.5 NaN -Infinity 10\n0.5 NaN -Infinity 0\n6.5 NaN -Infinity 6\n3.5 NaN -Infinity 3\nexit 0");
    expect(on.assembly).not.toContain("__ntsc_probe_sum__value:");
    expect(on.assembly).toContain("__ntsc_probe_loose__value:");
    // There an address is wider than an entry accepts, and only a general version reads it.
    const dir = scratchFolder("numeric-lane"), entry = join(dir, "case.ts");
    try {
      writeFileSync(entry, source);
      const keeps = (platform: "darwin" | "linux" | "android", arch: "arm64" | "x86_64"): boolean =>
        /__ntsc_probe_sum__value:/.test(compileToAssembly({ entry, arch, platform, format: platform === "darwin" ? "macho" : "elf", optLevel: "O2" }).assembly);
      expect([keeps("darwin", "arm64"), keeps("linux", "x86_64"), keeps("linux", "arm64"), keeps("android", "arm64")]).toEqual([false, false, true, true]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

test("a runtime function without parameters has no way out for a refused argument", () => {
  const built = compileToAssembly({ entry: join(import.meta.dir, "../../../../../../fixtures/checks/language/object_literal_written_order.ts"), optLevel: "O2" });
  const lines = (typeof built === "string" ? built : built.assembly).split("\n").map((line) => line.trim());
  const defined = lines.some((line) => /^_+ntsc_num__words:$/.test(line));
  expect(lines.some((line) => /^(b|jmp) _+ntsc_num__words$/.test(line))).toBe(defined);
});
