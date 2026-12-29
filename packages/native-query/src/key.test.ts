import { expect, test } from "bun:test";
import { hashKey, KeyMap, KeyStart, partialMatchKey, type QueryKey } from "./key.ts";

let seed = 20261229;
const next = (top: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) % top;
const texts = ["a", "b", "c", "", "id"], shared = { when: NaN };
/** Few values on purpose: the keys have to meet. */
function part(depth: number): unknown {
  switch (next(depth > 2 ? 8 : 12)) {
    case 0: case 1: return texts[next(texts.length)];
    case 2: case 3: return next(3);
    case 4: return next(2) === 0;
    case 5: return next(2) === 0 ? null : undefined;
    case 6: return next(4) === 0 ? NaN : -0;
    case 7: return next(4) === 0 ? new Date(next(2)) : next(3) === 0 ? shared : "b";
    case 8: case 9: return key(depth + 1);
    default: return Object.fromEntries(Array.from({ length: next(4) }, () => [texts[next(texts.length)]!, part(depth + 1)]));
  }
}
const key = (depth: number): QueryKey => Array.from({ length: next(4) }, () => part(depth));

test("a beginning looked for among the keys that were read finds what partialMatchKey finds", () => {
  let found = 0;
  for (let round = 0; round < 300; round++) {
    const kept = new KeyMap<QueryKey>(), all: QueryKey[] = [];
    for (let index = 0; index < 40; index++) {
      const one = key(0), hash = hashKey(one);
      if (kept.get(hash) !== undefined) continue;
      kept.set(hash, one, one);
      all.push(one);
    }
    // Finding by another key of the same text must not change what the query is known by.
    for (let index = 0; index < 20; index++) kept.find(key(0));
    for (let index = 0; index < 40; index++) {
      const some = all[next(all.length)]!, wanted = next(3) === 0 ? some : next(2) === 0 ? some.slice(0, next(some.length + 1)) : key(0), start = new KeyStart(wanted), here: QueryKey[] = [];
      kept.forEach((value, entry) => { if (start.isOf(entry)) here.push(value); });
      const right = all.filter((one) => partialMatchKey(one, wanted));
      expect(here).toEqual(right);
      found += right.length;
    }
  }
  expect(found).toBeGreaterThan(10000);
});

test("the parts of a key do not run into those of the next list", () => {
  const isOf = (whole: QueryKey, wanted: QueryKey): boolean => {
    const kept = new KeyMap<number>();
    kept.set("one", whole, 1);
    return kept.first((_value, entry) => new KeyStart(wanted).isOf(entry)) !== undefined;
  };
  expect([isOf([["a"], "b"], [["a", "b"]]), isOf([["a", "b"]], [["a"]]), isOf([["a"], "b"], [["a"], "b"]), isOf([{ a: 1 }, 2], [{ a: 1, b: 2 }])]).toEqual([false, true, true, false]);
  expect([isOf([null], [undefined]), isOf([1], [1, undefined]), isOf([{ a: 1 }], [{ b: undefined }]), isOf([{ b: { a: 1 }, a: 2 }], [{ a: 1 }])]).toEqual([false, true, true, false]);
});
