import { plugin } from "bun";
import { describe, expect, test } from "bun:test";
import type { Disk } from "./disk.ts";

// The modules of the compiler that the store imports are, in Bun, the ones of the language.
plugin({
  name: "native modules of native-kv",
  setup(build) {
    build.module("native:string", () => ({ exports: {}, loader: "object" }));
    build.module("native:json", () => ({ exports: { JSON, jsonReader: (read?: (text: string) => unknown) => read ?? ((text: string): unknown => JSON.parse(text)) }, loader: "object" }));
    build.module("native:map", () => ({ exports: { Map }, loader: "object" }));
    build.module("native:set", () => ({ exports: { Set }, loader: "object" }));
  },
});
const { kvOver, textImage } = await import("./kv.ts");
const { HEADER_SIZE, HEAD_SIZE, TEXT, writeHeader, writeRecord } = await import("./record.ts");

function fake(start?: Uint8Array) {
  const file = { data: start, bad: undefined as Uint8Array | undefined, appends: 0, replaces: 0, syncs: 0, closed: false, failing: false };
  const disk: Disk = {
    read: () => file.data?.slice(),
    append: (bytes) => {
      if (file.failing) throw new Error("disk full");
      file.data = new Uint8Array([...(file.data ?? []), ...bytes]);
      file.appends++;
    },
    cut: (length) => { file.data = file.data?.slice(0, length); },
    replace: (bytes) => {
      if (file.failing) throw new Error("disk full");
      file.data = bytes.slice();
      file.replaces++;
    },
    sync: () => { file.syncs++; },
    keepBad: (bytes) => { file.bad = bytes.slice(); },
    close: () => { file.closed = true; },
  };
  return { file, open: () => kvOver(disk) };
}

describe("a kv", () => {
  test("keeps each kind, and reads it back after it is opened again", () => {
    const { file, open } = fake(), box = open();
    box.set("t", "\ufeffç 😀 \u0000");
    box.set("n", -0);
    box.set("nan", NaN);
    box.set("f", true);
    box.set("b", Buffer.from([1, 2, 3]));
    box.setObject("o", { a: [1] });
    box.set("__proto__", "é");
    for (const one of [box, open()]) {
      expect(one.getString("t")).toBe("\ufeffç 😀 \u0000");
      expect(Object.is(one.getNumber("n"), -0)).toBe(true);
      expect(one.getNumber("nan")).toBeNaN();
      expect(one.getBoolean("f")).toBe(true);
      expect([...new Uint8Array(one.getBuffer("b")!)]).toEqual([1, 2, 3]);
      expect(one.getObject<{ a: number[] }>("o")).toEqual({ a: [1] });
      expect(one.getAllKeys()).toEqual(["t", "n", "nan", "f", "b", "o", "__proto__"]);
      expect(one.getAllKeys("n")).toEqual(["n", "nan"]);
      expect([one.getString("none"), one.getNumber("none"), one.getBoolean("none"), one.getBuffer("none"), one.getObject("none"), one.contains("none")]).toEqual([undefined, undefined, undefined, undefined, undefined, false]);
      expect(() => one.getNumber("t")).toThrow(new TypeError("native-kv: \"t\" holds a text, not a number"));
      expect(() => one.getObject("t")).toThrow(TypeError);
      expect(one.lost).toBe(0);
    }
    expect(file.appends).toBe(7);
  });

  test("copies the bytes that come in and go out, of an array or of a buffer", () => {
    const { open } = fake(), box = open(), given = new Uint8Array([1]), buffer = new Uint8Array([7, 8]).buffer;
    box.set("b", given);
    box.set("u", buffer);
    given[0] = 2;
    new Uint8Array(buffer)[0] = 0;
    new Uint8Array(box.getBuffer("b")!)[0] = 3;
    expect([...new Uint8Array(box.getBuffer("b")!)]).toEqual([1]);
    expect([...new Uint8Array(open().getBuffer("u")!)]).toEqual([7, 8]);
    box.set("part", new Uint8Array(new Uint8Array([1, 2, 3, 4]).buffer, 1, 2));
    expect([...new Uint8Array(box.getBuffer("part")!)]).toEqual([2, 3]);
  });

  test("writes nothing for the same value, and tells who listens of the rest", () => {
    const { file, open } = fake(), box = open(), heard: string[] = [];
    box.set("a", "1");
    box.set("n", 1);
    const before = file.appends, listener = box.addOnValueChangedListener((key) => heard.push(key));
    box.set("a", "1");
    box.set("n", 1);
    open().set("a", "1");
    expect(file.appends).toBe(before);
    expect(box.remove("none")).toBe(false);
    box.set("a", 1);
    expect(box.remove("n")).toBe(true);
    box.clearAll();
    box.clearAll();
    listener.remove();
    listener.remove();
    box.set("z", "1");
    expect(heard).toEqual(["a", "n", "a"]);
    expect(open().getAllKeys()).toEqual(["z"]);
  });

  test("has each listener on its own, also of one function, and one may leave as it hears", () => {
    const { open } = fake(), box = open(), heard: string[] = [];
    const listener = (key: string) => void heard.push(key);
    const first = box.addOnValueChangedListener(listener), second = box.addOnValueChangedListener(listener);
    box.set("a", 1);
    first.remove();
    box.set("b", 1);
    expect(heard).toEqual(["a", "a", "b"]);
    second.remove();
    const once = box.addOnValueChangedListener((key) => { heard.push(key); once.remove(); });
    box.addOnValueChangedListener((key) => heard.push("still " + key));
    box.set("c", 1);
    box.set("d", 1);
    expect(heard.slice(3)).toEqual(["c", "still c", "still d"]);
  });

  test("says its id, how many keys it has and the bytes of its file", () => {
    const { file, open } = fake(), box = open();
    expect([box.id, box.length, box.byteSize]).toEqual(["", 0, 0]);
    box.set("a", 1);
    box.set("b", 2);
    box.set("a", 3);
    expect([box.length, box.byteSize]).toEqual([2, file.data!.length]);
    box.remove("a");
    expect([box.length, box.byteSize]).toEqual([1, file.data!.length]);
  });

  test("is made again by trim, when something no longer counts", () => {
    const { file, open } = fake(), box = open();
    box.trim();
    box.set("a", 1);
    box.trim();
    expect(file.replaces).toBe(0);
    box.set("a", 2);
    box.set("b", "x");
    box.remove("b");
    const before = box.byteSize;
    box.trim();
    box.trim();
    expect(file.replaces).toBe(1);
    expect(box.byteSize).toBeLessThan(before);
    expect([box.byteSize, open().getNumber("a"), open().length]).toEqual([file.data!.length, 2, 1]);
    box.set("a", 3);
    file.failing = true;
    expect(() => box.trim()).toThrow("disk full");
    expect([box.getNumber("a"), box.byteSize]).toEqual([3, file.data!.length]);
  });

  test("imports each key and value of another, over what it has", () => {
    const from = fake().open(), { file, open } = fake(), box = open(), heard: string[] = [];
    from.set("t", "ç 😀");
    from.set("n", -0);
    from.set("f", false);
    from.set("b", new Uint8Array([1, 2]));
    from.setObject("o", { a: 1 });
    box.set("t", "old");
    box.set("kept", 1);
    box.addOnValueChangedListener((key) => heard.push(key));
    expect(box.importAllFrom(from)).toBe(5);
    expect(heard).toEqual(["t", "n", "f", "b", "o"]);
    for (const one of [box, open()]) {
      expect([one.getString("t"), one.getBoolean("f"), one.getNumber("kept"), one.length]).toEqual(["ç 😀", false, 1, 6]);
      expect(Object.is(one.getNumber("n"), -0)).toBe(true);
      expect([...new Uint8Array(one.getBuffer("b")!)]).toEqual([1, 2]);
      expect(one.getObject<{ a: number }>("o")).toEqual({ a: 1 });
    }
    // Its bytes are its own: what `from` does after does not reach here.
    from.set("t", "later");
    expect(box.getString("t")).toBe("ç 😀");
    const appends = file.appends;
    expect(box.importAllFrom(box)).toBe(6);
    expect(file.appends).toBe(appends);
    from.close();
    expect(() => box.importAllFrom(from)).toThrow("importAllFrom takes an open Kv");
  });

  test("does with what is still in the bytes of the file what it does with the rest", () => {
    const { file, open } = fake(), first = open();
    first.set("t", "ç");
    first.set("n", 2.5);
    first.set("f", true);
    first.set("b", new Uint8Array([4, 5]));
    first.setObject("o", { a: 1 });
    first.set("chave ç", "é");
    const box = open(), appends = file.appends;
    box.set("t", "ç");
    box.set("n", 2.5);
    box.set("f", true);
    box.set("b", new Uint8Array([4, 5]));
    box.set("chave ç", "é");
    expect(file.appends).toBe(appends);
    const other = fake().open();
    expect(other.importAllFrom(open())).toBe(6);
    expect([other.getString("t"), other.getNumber("n"), other.getBoolean("f"), other.getString("chave ç")]).toEqual(["ç", 2.5, true, "é"]);
    expect([...new Uint8Array(other.getBuffer("b")!)]).toEqual([4, 5]);
    expect(other.getObject<{ a: number }>("o")).toEqual({ a: 1 });
    const again = open();
    again.set("t", "x");
    again.trim();
    expect([...new Uint8Array(again.getBuffer("b")!)]).toEqual([4, 5]);
    expect([open().getString("t"), open().getString("chave ç"), open().getNumber("n"), open().length]).toEqual(["x", "é", 2.5, 6]);
  });

  test("copies the values of a file too big to be kept whole", () => {
    const { open } = fake(), first = open(), long = "x".repeat(400_000);
    for (const key of ["a", "b", "c"]) first.set(key, long + key);
    first.set("n", 7);
    const box = open();
    expect(box.byteSize).toBeGreaterThan(1 << 20);
    expect([box.getString("c"), box.getNumber("n"), box.length]).toEqual([long + "c", 7, 4]);
  });

  test("a disk that refuses leaves the memory as it was, and the caller hears it", () => {
    const { file, open } = fake(), box = open();
    box.set("a", "1");
    file.failing = true;
    expect(() => box.set("a", "2")).toThrow("disk full");
    expect(() => box.remove("a")).toThrow("disk full");
    expect(() => box.clearAll()).toThrow("disk full");
    expect(box.getString("a")).toBe("1");
  });

  test("refuses a key that is empty or too long, and anything after close", () => {
    const { file, open } = fake(), box = open();
    expect(() => box.set("", 1)).toThrow(RangeError);
    expect(() => box.set("é".repeat(32768), 1)).toThrow(RangeError);
    box.set("é".repeat(32767), 1);
    expect(() => box.setObject("u", undefined)).toThrow(TypeError);
    box.flush();
    box.flush();
    expect(file.syncs).toBe(1);
    box.close();
    expect(file.closed).toBe(true);
    for (const use of [() => box.getString("a"), () => box.set("a", 1), () => box.contains("a"), () => box.getAllKeys(), () => box.flush(), () => box.close(), () => box.state(), () => box.length, () => box.byteSize, () => box.trim(), () => box.clearAll(), () => box.importAllFrom(box), () => box.addOnValueChangedListener(() => {})]) expect(use).toThrow("closed");
  });

  test("is a storage of texts", () => {
    const { open } = fake(), state = open().state();
    expect(state.getItem("a")).toBeNull();
    state.setItem("a", "1");
    expect(state.getItem("a")).toBe("1");
    state.removeItem("a");
    expect(state.getItem("a")).toBeNull();
  });

  test("a file cut anywhere keeps the whole records, and the rest goes aside", () => {
    const whole = textImage(new Map([["a", "1"], ["b", "2"], ["", "left out"]]));
    const first = textImage(new Map([["a", "1"]])).length;
    for (let cut = 0; cut <= whole.length; cut++) {
      const { file, open } = fake(whole.slice(0, cut)), box = open();
      const kept = cut < 8 ? 0 : cut < first ? 8 : cut < whole.length ? first : whole.length;
      expect(box.lost).toBe(cut < 8 ? 0 : cut - kept);
      expect(file.data?.length).toBe(kept);
      expect(box.getAllKeys()).toEqual(cut < first ? [] : cut < whole.length ? ["a"] : ["a", "b"]);
      expect(file.bad?.length).toBe(box.lost === 0 ? undefined : box.lost);
      box.set("c", "3");
      expect(open().getString("c")).toBe("3");
      expect(open().lost).toBe(0);
    }
    const { file, open } = fake(new TextEncoder().encode("[[\"a\",\"1\"]]"));
    expect([open().lost, file.bad?.length, file.data?.length]).toEqual([11, 11, 0]);
  });

  test("is made again with a text of the file that was not UTF-8, which grows when it is encoded", () => {
    // Only a file made by hand has this: the CRC is right and the bytes are no text.
    const made = new Uint8Array(HEADER_SIZE + HEAD_SIZE + 1 + 3);
    writeHeader(made);
    writeRecord(made, HEADER_SIZE, TEXT, new TextEncoder().encode("t"), new Uint8Array([0xff, 0xfe, 0xc0]));
    const { file, open } = fake(made), box = open(), read = box.getString("t");
    expect(read).toBe("\ufffd\ufffd\ufffd");
    for (let i = 0; i < 200; i++) box.set("k", new Uint8Array(1000).fill(i));
    expect(file.replaces).toBeGreaterThan(0);
    expect(open().getString("t")).toBe(read!);
    expect(open().lost).toBe(0);
  });

  test("is made again when what no longer counts is the most of it, and goes on when that fails", () => {
    const { file, open } = fake(), box = open(), long = "x".repeat(10000);
    box.set("n", 7);
    box.set("b", new Uint8Array([9]));
    for (let i = 0; i < 40; i++) box.set("big", long + i);
    expect(file.replaces).toBeGreaterThan(0);
    expect(file.data!.length).toBeLessThan(100000);
    const again = open();
    expect([again.getNumber("n"), new Uint8Array(again.getBuffer("b")!)[0], again.getString("big"), again.getAllKeys().length]).toEqual([7, 9, long + 39, 3]);
    const failing = fake(), other = failing.open();
    const real = failing.file;
    let tries = 0;
    const refusing = kvOver({
      read: () => undefined,
      append: (bytes) => { real.appends += bytes.length > 0 ? 1 : 0; },
      cut: () => {},
      replace: () => { tries++; throw new Error("disk full"); },
      sync: () => {},
      keepBad: () => {},
      close: () => {},
    });
    for (let i = 0; i < 40; i++) refusing.set("big", long + i);
    expect(refusing.getString("big")).toBe(long + 39);
    expect(tries).toBeGreaterThan(0);
    expect(tries).toBeLessThan(8);
    other.close();
  });
});
