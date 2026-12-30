import { plugin } from "bun";
import { describe, expect, test } from "bun:test";
import type { Disk } from "@meedwire/native-kv";
import type { StoreFile } from "./store.ts";

// The modules of the compiler that the store imports are, in Bun, the ones of the language.
plugin({
  name: "native modules of the store",
  setup(build) {
    build.module("native:string", () => ({ exports: {}, loader: "object" }));
    build.module("native:json", () => ({ exports: { JSON, jsonReader: (read?: (text: string) => unknown) => read ?? ((text: string): unknown => JSON.parse(text)) }, loader: "object" }));
    build.module("native:map", () => ({ exports: { Map }, loader: "object" }));
    build.module("native:set", () => ({ exports: { Set }, loader: "object" }));
  },
});
const { migrating, readEntries, storeOver } = await import("./store.ts");
const { kvOver } = await import("@meedwire/native-kv");

const encode = (text: string) => new TextEncoder().encode(text);

function fakes(old?: Uint8Array) {
  const file = { bytes: undefined as Uint8Array | undefined, appends: 0, syncs: 0, aside: 0, failing: false, old }, failures: unknown[] = [];
  const give = (bytes: Uint8Array): void => {
    if (file.failing) throw new Error("disk full");
    file.bytes = bytes;
  };
  const disk: Disk = {
    read: () => file.bytes?.slice(),
    append: (bytes) => { give(new Uint8Array([...(file.bytes ?? []), ...bytes])); file.appends++; },
    cut: (length) => { file.bytes = file.bytes?.slice(0, length); },
    replace: (bytes) => give(bytes.slice()),
    sync: () => { file.syncs++; },
    keepBad: () => {},
    close: () => {},
  };
  const before: StoreFile = {
    read: () => file.old,
    exists: () => file.old !== undefined,
    remove: () => { file.old = undefined; },
    setAside: () => { file.aside++; file.old = undefined; },
  };
  const open = () => storeOver(kvOver(migrating(disk, before)), (error) => void failures.push(error), before);
  return { file, failures, open };
}

describe("a store", () => {
  test("is read from memory, and a change is in the file when the call returns", () => {
    const { file, open } = fakes(), store = open();
    store.write("a", "1");
    store.write("b", "ç 😀 \u0000");
    store.write("a", "2");
    expect(store.read("a")).toBe("2");
    expect(file.appends).toBe(3);
    expect(open().read("b")).toBe("ç 😀 \u0000");
    expect(open().keys()).toEqual(["a", "b"]);
    store.flush();
    store.flush();
    expect(file.syncs).toBe(1);
  });

  test("removes, and writes nothing when nothing changed", () => {
    const { file, open } = fakes(), store = open();
    store.write("a", "1");
    store.write("a", "1");
    expect(store.remove("none")).toBe(false);
    expect(file.appends).toBe(1);
    expect(store.remove("a")).toBe(true);
    expect(open().keys()).toEqual([]);
  });

  test("keeps what did not go, for the next change or flush", () => {
    const { file, failures, open } = fakes(), store = open();
    store.write("old", "1");
    file.failing = true;
    store.write("a", "1");
    expect(store.remove("old")).toBe(true);
    expect(failures.length).toBe(2);
    expect([store.read("a"), store.read("old"), store.keys()]).toEqual(["1", undefined, ["a"]]);
    expect(() => store.flush()).toThrow("disk full");
    file.failing = false;
    store.write("b", "2");
    expect([open().keys(), open().read("a")]).toEqual([["a", "b"], "1"]);
  });

  test("trim leaves no byte of what was removed, nor the old file", () => {
    const { file, open } = fakes(encode("[[\"session\",\"Dona Maria\"],[\"kept\",\"2\"]]")), store = open(), text = () => new TextDecoder().decode(file.bytes);
    store.remove("session");
    expect([text().includes("Dona Maria"), file.old !== undefined]).toEqual([true, true]);
    store.trim();
    expect([text().includes("Dona Maria"), file.old, open().keys()]).toEqual([false, undefined, ["kept"]]);
  });

  test("refuses a key that no try would write", () => {
    const { failures, open } = fakes(), store = open();
    expect(() => store.write("", "1")).toThrow(RangeError);
    expect(failures).toEqual([]);
    store.flush();
  });

  test("brings the file of the old form once, and leaves it there", () => {
    const old = encode("[[\"a\",\"[1],\\\"]\"],[\"__proto__\",\"é\"],[\"\",\"no key\"]]");
    const { file, open } = fakes(old), store = open();
    expect([store.keys(), store.read("a"), store.read("__proto__")]).toEqual([["a", "__proto__"], "[1],\"]", "é"]);
    expect(file.old).toBe(old);
    store.remove("a");
    expect(open().keys()).toEqual(["__proto__"]);
  });

  test("an old file cut anywhere is set aside, and the store starts empty", () => {
    const whole = encode(JSON.stringify([["a", "[1],\"]"], ["__proto__", "é"]]));
    for (let cut = 0; cut < whole.length; cut++) {
      const { file, open } = fakes(whole.slice(0, cut));
      expect(open().keys()).toEqual([]);
      expect(file.aside).toBe(1);
    }
  });

  test("another shape is not a store", () => {
    for (const text of ["{}", "[1]", "[[\"a\"]]", "[[\"a\",1]]", "null"]) expect(readEntries(encode(text))).toBeUndefined();
  });
});
