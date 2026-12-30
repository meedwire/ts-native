// Tries to break the store by what the contract says (`../README.md`), with a disk in memory: a file cut or changed at any byte, rubbish at its
// end, a disk that refuses, and thousands of operations against a `Map`. It comes in only by `kvOver`.
import { plugin } from "bun";
import { expect, test } from "bun:test";
import { crc32 } from "node:zlib";
import type { Disk } from "./disk.ts";
import type { Kv } from "./kv.ts";

// The modules of the compiler that the store imports are, in Bun, the ones of the language.
plugin({
  name: "native modules of native-kv, for the torn files",
  setup(build) {
    build.module("native:string", () => ({ exports: {}, loader: "object" }));
    build.module("native:json", () => ({ exports: { JSON, jsonReader: (read?: (text: string) => unknown) => read ?? ((text: string): unknown => JSON.parse(text)) }, loader: "object" }));
    build.module("native:map", () => ({ exports: { Map }, loader: "object" }));
    build.module("native:set", () => ({ exports: { Set }, loader: "object" }));
  },
});
const { kvOver } = await import("./kv.ts");

const bytesOf = (box: Kv, key: string): Uint8Array | undefined => {
  const buffer = box.getBuffer(key);
  return buffer === undefined ? undefined : new Uint8Array(buffer);
};

class FakeDisk implements Disk {
  data: Uint8Array | undefined;
  bad: Uint8Array | undefined;
  closed = false;
  /** How the next `append` fails: nothing goes, or a part stays and every later one is refused. */
  appendFault: "none" | "whole" | "part" = "none";
  replaceFails = false;
  replaced = 0;
  private broken = false;

  constructor(data?: Uint8Array) {
    this.data = data?.slice();
  }
  private alive(): void {
    if (this.closed) throw new Error("the disk was called after close");
  }
  read(): Uint8Array | undefined {
    this.alive();
    return this.data?.slice();
  }
  append(bytes: Uint8Array): void {
    this.alive();
    if (this.broken) throw new Error("part of a write is at the end");
    if (this.appendFault === "whole") throw new Error("disk full");
    if (this.appendFault === "part") {
      this.broken = true;
      this.data = join(this.data ?? new Uint8Array(0), bytes.subarray(0, bytes.length >> 1));
      throw new Error("disk full, and the cut failed");
    }
    this.data = join(this.data ?? new Uint8Array(0), bytes);
  }
  cut(length: number): void {
    this.alive();
    this.data = this.data?.slice(0, length);
  }
  replace(bytes: Uint8Array): void {
    this.alive();
    if (this.replaceFails) throw new Error("could not replace");
    this.replaced++;
    this.data = bytes.slice();
  }
  sync(): void {
    this.alive();
  }
  keepBad(bytes: Uint8Array): void {
    this.alive();
    this.bad = bytes.slice();
  }
  close(): void {
    this.alive();
    this.closed = true;
  }
}

function join(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

type Value = { kind: "text"; value: string } | { kind: "number"; value: number } | { kind: "flag"; value: boolean } | { kind: "bytes"; value: Uint8Array };
type Model = Map<string, Value>;

function put(box: Kv, model: Model, key: string, value: Value): void {
  box.set(key, value.value);
  model.set(key, value);
}
function expectSame(box: Kv, model: Model, what: string): void {
  expect([...box.getAllKeys()].sort(), what).toEqual([...model.keys()].sort());
  for (const [key, entry] of model) {
    const got = entry.kind === "text" ? box.getString(key) : entry.kind === "number" ? box.getNumber(key) : entry.kind === "flag" ? box.getBoolean(key) : bytesOf(box, key);
    // `toEqual` tells -0 from 0 and takes NaN for NaN.
    expect(got, what + " " + key).toEqual(entry.value);
  }
}

/** A file made by the store itself, with what it held at the end of each record. */
function sample(): { bytes: Uint8Array; ends: number[]; models: Model[] } {
  const disk = new FakeDisk(), box = kvOver(disk), model: Model = new Map();
  box.set("first", "1");
  box.remove("first");
  const ends = [8], models: Model[] = [new Map()];
  // The two records above, which the loop below does not see.
  const header = 8, firstEnd = header + 12 + 5 + 1, removedEnd = firstEnd + 12 + 5;
  ends.push(firstEnd, removedEnd);
  const onlyFirst: Model = new Map();
  onlyFirst.set("first", { kind: "text", value: "1" });
  models.push(onlyFirst, new Map());
  const steps: (() => void)[] = [
    () => put(box, model, "name", { kind: "text", value: "Pão de queijo 😀" }),
    () => put(box, model, "n", { kind: "number", value: -0 }),
    () => put(box, model, "nan", { kind: "number", value: NaN }),
    () => put(box, model, "yes", { kind: "flag", value: true }),
    () => put(box, model, "raw", { kind: "bytes", value: new Uint8Array([0, 255, 0, 0, 0, 0, 7]) }),
    () => put(box, model, "empty", { kind: "text", value: "" }),
    () => put(box, model, "none", { kind: "bytes", value: new Uint8Array(0) }),
    () => put(box, model, "name", { kind: "text", value: "other" }),
    () => { box.remove("yes"); model.delete("yes"); },
    () => { box.clearAll(); model.clear(); },
    () => put(box, model, "ção/1", { kind: "number", value: 1.5 }),
  ];
  for (const step of steps) {
    step();
    ends.push(disk.data!.length);
    models.push(new Map(model));
  }
  return { bytes: disk.data!.slice(), ends, models };
}
const made = sample();

/** The last record that ends at or before `length`. */
function lastWhole(length: number): number {
  let found = 0;
  for (let index = 0; index < made.ends.length; index++) if (made.ends[index]! <= length) found = index;
  return found;
}

/** Opens `bytes`, expects `model`, and that the store still writes and reads after. */
function reopens(bytes: Uint8Array, model: Model, what: string): { box: Kv; disk: FakeDisk; lost: number } {
  const disk = new FakeDisk(bytes), box = kvOver(disk), lost = box.lost;
  expectSame(box, model, what);
  box.set("after", "damage");
  box.close();
  const again = kvOver(new FakeDisk(disk.data));
  expect(again.lost, what + ": lost on the second opening").toBe(0);
  const later: Model = new Map(model);
  later.set("after", { kind: "text", value: "damage" });
  expectSame(again, later, what + " reopened");
  return { box: again, disk, lost };
}

test("the file starts with the header of the contract", () => {
  expect([...made.bytes.subarray(0, 8)]).toEqual([0x4e, 0x4b, 0x56, 1, 0, 0, 0, 0]);
  expect(made.ends.at(-1)).toBe(made.bytes.length);
});

test("cut at every byte, what was whole before is there", () => {
  for (let length = 0; length <= made.bytes.length; length++) {
    const index = lastWhole(length), cut = made.bytes.slice(0, length);
    const { disk, lost } = reopens(cut, made.models[index]!, "cut at " + length);
    if (length < 8) continue;
    const tail = length - made.ends[index]!;
    expect(lost, "lost, cut at " + length).toBe(tail);
    if (tail > 0) expect(disk.bad, "the .bad, cut at " + length).toEqual(cut.slice(made.ends[index]!));
  }
});

test("a changed byte loses its record and what follows, nothing before", () => {
  for (let at = 0; at < made.bytes.length; at++) {
    for (const flip of [0x01, 0xff]) {
      const changed = made.bytes.slice();
      changed[at] = changed[at]! ^ flip;
      const what = "byte " + at + " ^ " + flip;
      if (at < 8) {
        const { disk, lost } = reopens(changed, new Map(), what);
        expect(lost, what).toBe(changed.length);
        expect(disk.bad, what).toEqual(changed);
      } else {
        const index = lastWhole(at);
        const { lost } = reopens(changed, made.models[index]!, what);
        expect(lost, what).toBe(changed.length - made.ends[index]!);
      }
    }
  }
});

function seeded(seed: number): (below: number) => number {
  let state = seed >>> 0 || 1;
  return (below: number): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % below;
  };
}

test("zeros or rubbish at the end lose only themselves, after a whole file or a cut one", () => {
  const random = seeded(7);
  for (const length of [1, 4, 11, 12, 13, 64, 4096]) {
    for (const rubbish of [new Uint8Array(length), new Uint8Array(length).fill(0xff), Uint8Array.from({ length }, () => random(256))]) {
      for (const base of [made.bytes.length, made.bytes.length - 3, 8]) {
        const index = lastWhole(base), file = join(made.bytes.slice(0, base), rubbish);
        const { lost } = reopens(file, made.models[index]!, length + " bytes of " + rubbish[0] + " after " + base);
        expect(lost).toBe(file.length - made.ends[index]!);
      }
    }
  }
});

function record(key: Uint8Array | string, type: number, value: Uint8Array, lie?: { valueLength?: number; keyLength?: number; zero?: number }): Uint8Array {
  const name = typeof key === "string" ? new TextEncoder().encode(key) : key;
  const out = new Uint8Array(12 + name.length + value.length), view = new DataView(out.buffer);
  view.setUint32(4, lie?.valueLength ?? value.length, true);
  view.setUint16(8, lie?.keyLength ?? name.length, true);
  out[10] = type;
  out[11] = lie?.zero ?? 0;
  out.set(name, 12);
  out.set(value, 12 + name.length);
  view.setUint32(0, crc32(out.subarray(4)), true);
  return out;
}

test("a record made by hand with the right check is read", () => {
  const box = kvOver(new FakeDisk(join(made.bytes, record("hand", 1, new TextEncoder().encode("made")))));
  expect(box.getString("hand")).toBe("made");
  expect(box.lost).toBe(0);
});

test("absurd sizes end the reading, without a throw and without the memory they ask for", () => {
  const last = made.models.at(-1)!, some = new TextEncoder().encode("x");
  for (const lie of [{ valueLength: 0xffffffff }, { valueLength: 0x7fffffff }, { valueLength: 0xfffffff0 }, { keyLength: 0xffff }, { valueLength: 0xffffffff, keyLength: 0xffff }, { valueLength: 2 }]) {
    const bad = record("k", 1, some, lie), { lost } = reopens(join(made.bytes, bad), last, JSON.stringify(lie));
    expect(lost).toBe(bad.length);
  }
});

test("an unknown kind ends the reading, even with the right check", () => {
  for (const type of [7, 8, 127, 255]) {
    const tail = join(record("k", type, new Uint8Array([1])), record("later", 1, new Uint8Array([65])));
    const { lost } = reopens(join(made.bytes, tail), made.models.at(-1)!, "kind " + type);
    expect(lost).toBe(tail.length);
  }
});

test("records that no store writes, with the right check, never make the opening throw", () => {
  const bytes = (...values: number[]): Uint8Array => new Uint8Array(values);
  const odd: [string, Uint8Array][] = [
    ["number of 3 bytes", record("odd", 2, bytes(1, 2, 3))],
    ["number of 9 bytes", record("odd", 2, new Uint8Array(9))],
    ["number with no bytes", record("odd", 2, bytes())],
    ["flag with no bytes", record("odd", 3, bytes())],
    ["flag of 2", record("odd", 3, bytes(2))],
    ["text that is not UTF-8", record("odd", 1, bytes(0xff, 0xfe, 0xc0))],
    ["JSON that is not", record("odd", 5, bytes(123))],
    ["a removal with a value", record("odd", 0, bytes(1, 2))],
    ["no key", record("", 1, bytes(65))],
    ["clear with a key", record("odd", 6, bytes())],
    ["the reserved byte", record("odd", 1, bytes(65), { zero: 9 })],
    ["a key that is not UTF-8", record(bytes(0xff, 0xff), 1, bytes(65))],
  ];
  const before = made.models.at(-1)!;
  for (const [what, extra] of odd) {
    const disk = new FakeDisk(join(made.bytes, extra));
    const box = kvOver(disk);
    // Whatever it takes of the odd record, what was there stays, unless the record clears all.
    if (what !== "clear with a key") for (const [key, entry] of before) expect(entry, what).toEqual({ kind: "number", value: box.getNumber(key)! });
    box.getAllKeys();
    box.set("after", "damage");
    box.close();
    expect(kvOver(new FakeDisk(disk.data)).getString("after"), what).toBe("damage");
  }
});

test("a header that is not this one sends the whole file to .bad", () => {
  const random = seeded(11);
  for (const file of [
    Uint8Array.from({ length: 200 }, () => random(256)),
    new Uint8Array(100),
    join(new Uint8Array([0x4e, 0x4b, 0x56, 2, 0, 0, 0, 0]), made.bytes.subarray(8)),
    new TextEncoder().encode("{\"name\":\"a store of another kind\"}"),
  ]) {
    const { disk, lost } = reopens(file, new Map(), "header of " + file[0]);
    expect(lost).toBe(file.length);
    expect(disk.bad).toEqual(file);
  }
});

test("an append that throws leaves memory and file as they were", () => {
  const disk = new FakeDisk(), box = kvOver(disk), model: Model = new Map();
  put(box, model, "a", { kind: "text", value: "1" });
  put(box, model, "b", { kind: "number", value: 2 });
  const file = disk.data!.slice(), heard: string[] = [];
  box.addOnValueChangedListener((key) => heard.push(key));
  disk.appendFault = "whole";
  for (const change of [() => box.set("a", "new"), () => box.set("c", true), () => box.remove("b"), () => box.clearAll(), () => box.setObject("o", { x: 1 })]) {
    expect(change).toThrow("disk full");
    expectSame(box, model, "after a refused write");
  }
  expect(disk.data).toEqual(file);
  expect(heard).toEqual([]);
  disk.appendFault = "none";
  put(box, model, "a", { kind: "text", value: "new" });
  expectSame(box, model, "after the disk is back");
  expectSame(kvOver(new FakeDisk(disk.data)), model, "reopened");
});

test("a part of a write left at the end loses only itself", () => {
  const disk = new FakeDisk(), box = kvOver(disk), model: Model = new Map();
  put(box, model, "a", { kind: "text", value: "1" });
  disk.appendFault = "part";
  expect(() => box.set("b", "a value that does not go")).toThrow();
  disk.appendFault = "none";
  expect(() => box.set("c", "nor this one")).toThrow();
  expectSame(box, model, "with a broken disk");
  const again = kvOver(new FakeDisk(disk.data));
  expectSame(again, model, "reopened");
  expect(again.lost).toBeGreaterThan(0);
});

test("compaction keeps the file small and the values whole", () => {
  const disk = new FakeDisk(), box = kvOver(disk), model: Model = new Map();
  put(box, model, "kept", { kind: "text", value: "stays" });
  for (let turn = 0; turn < 400; turn++) put(box, model, "k" + (turn % 3), { kind: "bytes", value: new Uint8Array(1000).fill(turn & 255) });
  expect(disk.replaced).toBeGreaterThan(0);
  expect(disk.data!.length).toBeLessThan(90_000);
  expectSame(box, model, "compacted");
  box.close();
  expectSame(kvOver(new FakeDisk(disk.data)), model, "compacted and reopened");
});

test("a replace that throws leaves the old file in use", () => {
  const disk = new FakeDisk(), box = kvOver(disk), model: Model = new Map();
  disk.replaceFails = true;
  for (let turn = 0; turn < 300; turn++) put(box, model, "k" + (turn % 3), { kind: "bytes", value: new Uint8Array(1000).fill(turn & 255) });
  expect(disk.data!.length).toBeGreaterThan(250_000);
  expectSame(box, model, "not compacted");
  expectSame(kvOver(new FakeDisk(disk.data)), model, "not compacted and reopened");
  disk.replaceFails = false;
  for (let turn = 0; turn < 300; turn++) put(box, model, "k" + (turn % 3), { kind: "bytes", value: new Uint8Array(1000).fill((turn + 1) & 255) });
  expect(disk.data!.length).toBeLessThan(90_000);
  expectSame(box, model, "compacted later");
});

test("what was given or taken is not shared with the store", () => {
  const disk = new FakeDisk(), box = kvOver(disk), given = new Uint8Array([1, 2, 3]);
  box.set("b", given);
  given[0] = 9;
  expect(bytesOf(box, "b")).toEqual(new Uint8Array([1, 2, 3]));
  bytesOf(box, "b")![1] = 9;
  expect(bytesOf(box, "b")).toEqual(new Uint8Array([1, 2, 3]));
  box.set("b", given);
  expect(bytesOf(kvOver(new FakeDisk(disk.data)), "b")).toEqual(new Uint8Array([9, 2, 3]));
  const reopened = kvOver(new FakeDisk(disk.data));
  bytesOf(reopened, "b")![2] = 9;
  expect(bytesOf(reopened, "b")).toEqual(new Uint8Array([9, 2, 3]));
});

test("the same value writes nothing, and -0 is not 0", () => {
  const disk = new FakeDisk(), box = kvOver(disk);
  for (const [key, value] of [["t", "a"], ["n", 0], ["nan", NaN], ["f", false], ["b", new Uint8Array([1])]] as const) {
    box.set(key, value);
    const length = disk.data!.length;
    box.set(key, value);
    expect(disk.data!.length, key).toBe(length);
  }
  box.set("n", -0);
  expect(box.getNumber("n")).toBe(-0);
  expect(kvOver(new FakeDisk(disk.data)).getNumber("n")).toBe(-0);
});

test("a key is from 1 to 65535 bytes, and a refused one writes nothing", () => {
  const disk = new FakeDisk(), box = kvOver(disk), longest = "k".repeat(65535);
  box.set(longest, "fits");
  const length = disk.data!.length;
  for (const key of ["", "k".repeat(65536), "é".repeat(32768)]) {
    expect(() => box.set(key, "x"), key.length + " units").toThrow();
    expect(disk.data!.length).toBe(length);
  }
  expect(kvOver(new FakeDisk(disk.data)).getString(longest)).toBe("fits");
});

test("half a character reads the same before and after reopening", () => {
  const disk = new FakeDisk(), box = kvOver(disk);
  let refused = false;
  try {
    box.set("half \ud800", "a \udc00 b");
  } catch {
    refused = true;
  }
  if (refused) return;
  const again = kvOver(new FakeDisk(disk.data));
  expect(box.getAllKeys()).toEqual(again.getAllKeys());
  expect(box.getString("half \ud800")).toBe(again.getString("half \ud800"));
});

test("thousands of operations, with closing and opening, agree with a Map", () => {
  for (const seed of [1, 2, 3, 12345]) {
    const random = seeded(seed), model: Model = new Map();
    let disk = new FakeDisk(), box = kvOver(disk);
    const keys = ["a", "b", "c", "d/1", "d/2", "ç", "😀", "long/" + "x".repeat(300)];
    const value = (): Value => {
      switch (random(4)) {
        case 0: return { kind: "text", value: ["", "a", "é😀", "z".repeat(random(3000))][random(4)]! };
        case 1: return { kind: "number", value: [0, -0, 1, NaN, Infinity, -1.5, random(1000)][random(7)]! };
        case 2: return { kind: "flag", value: random(2) === 0 };
        default: return { kind: "bytes", value: new Uint8Array(random(random(20) === 0 ? 20000 : 40)).fill(random(256)) };
      }
    };
    for (let turn = 0; turn < 4000; turn++) {
      const key = keys[random(keys.length)]!, what = "seed " + seed + " turn " + turn, choice = random(100);
      if (choice < 60) put(box, model, key, value());
      else if (choice < 72) {
        box.remove(key);
        model.delete(key);
      } else if (choice < 73) {
        box.clearAll();
        model.clear();
      } else if (choice < 80) {
        disk.appendFault = "whole";
        let threw = false;
        try {
          box.set(key, "refused " + turn);
        } catch {
          threw = true;
        }
        disk.appendFault = "none";
        expect(threw, what).toBe(true);
      } else if (choice < 85) {
        disk.replaceFails = random(2) === 0;
      } else if (choice < 90) {
        box.close();
        disk = new FakeDisk(disk.data);
        box = kvOver(disk);
        expect(box.lost, what).toBe(0);
        expectSame(box, model, what);
      } else if (choice < 93) {
        box.flush();
      } else {
        expect(box.contains(key), what).toBe(model.has(key));
        expect(box.getAllKeys("d/").sort(), what).toEqual([...model.keys()].filter((name) => name.startsWith("d/")).sort());
      }
    }
    expectSame(box, model, "seed " + seed);
    box.close();
    expectSame(kvOver(new FakeDisk(disk.data)), model, "seed " + seed + " reopened");
  }
}, 60_000);
