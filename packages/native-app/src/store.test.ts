import { plugin } from "bun";
import { describe, expect, test } from "bun:test";
import type { StoreFile } from "./store.ts";

// The modules of the compiler that the store imports are, in Bun, the ones of the language.
plugin({
  name: "native modules of the store",
  setup(build) {
    build.module("native:json", () => ({ exports: { JSON }, loader: "object" }));
    build.module("native:map", () => ({ exports: { Map }, loader: "object" }));
  },
});
const { readEntries, storeOver, writeEntries } = await import("./store.ts");

function fakes(start?: Uint8Array) {
  const disk = { bytes: start, writes: 0, aside: 0, failing: false }, turn: (() => void)[] = [], failures: unknown[] = [];
  const file: StoreFile = {
    read: () => disk.bytes,
    write: (bytes) => {
      if (disk.failing) throw new Error("disk full");
      disk.bytes = bytes;
      disk.writes++;
    },
    setAside: () => { disk.aside++; disk.bytes = undefined; },
  };
  const open = () => storeOver(file, (run) => void turn.push(run), (error) => void failures.push(error));
  return { disk, failures, open, end: () => { for (const run of turn.splice(0)) run(); } };
}

describe("a store", () => {
  test("is read from memory, and the changes of a turn are one writing", () => {
    const { disk, open, end } = fakes(), store = open();
    store.write("a", "1");
    store.write("b", "ç 😀 \u0000");
    store.write("a", "2");
    expect(store.read("a")).toBe("2");
    expect(disk.writes).toBe(0);
    end();
    expect(disk.writes).toBe(1);
    expect(open().read("b")).toBe("ç 😀 \u0000");
    expect(open().keys()).toEqual(["a", "b"]);
  });

  test("removes, and writes nothing when nothing changed", () => {
    const { disk, open, end } = fakes(), store = open();
    store.write("a", "1");
    store.flush();
    end();
    store.write("a", "1");
    expect(store.remove("none")).toBe(false);
    store.flush();
    expect(disk.writes).toBe(1);
    expect(store.remove("a")).toBe(true);
    store.flush();
    expect(open().keys()).toEqual([]);
  });

  test("keeps what did not go, for the next writing", () => {
    const { disk, failures, open, end } = fakes(), store = open();
    disk.failing = true;
    store.write("a", "1");
    end();
    expect(failures.length).toBe(1);
    expect(() => store.flush()).toThrow("disk full");
    disk.failing = false;
    store.flush();
    expect(open().read("a")).toBe("1");
  });

  test("a file cut anywhere is set aside, and the store starts empty", () => {
    const whole = writeEntries(new Map([["a", "[1],\"]"], ["__proto__", "é"]]));
    expect(readEntries(whole)?.get("__proto__")).toBe("é");
    for (let cut = 0; cut < whole.length; cut++) {
      const { disk, open } = fakes(whole.slice(0, cut));
      expect(open().keys()).toEqual([]);
      expect(disk.aside).toBe(1);
    }
  });

  test("another shape is not a store", () => {
    for (const text of ["{}", "[1]", "[[\"a\"]]", "[[\"a\",1]]", "null"]) expect(readEntries(new TextEncoder().encode(text))).toBeUndefined();
  });
});
