import { console } from "native:console";
import { Map } from "native:map";
import { Set } from "native:set";
import __node_assert from "native:assert";

// A receiver typed by a native module (the `assert` singleton, a Map/Set iterator, a Map) and CAPTURED by a closure
// is a record-slot read in the IR: the passes that rewrite `x.method()` by the receiver's type must still see it.
// Compared with Node.

function run(f: () => void): void { f(); }

function withAlias(): void {
  const assert: typeof __node_assert = __node_assert;
  run(() => {
    assert.strictEqual(1, 1);
    run(() => {
      assert.strictEqual("a", "a");
      assert.ok(true);
      console.log("alias ok");
    });
  });
}
withAlias();

if ((1 as number) === 1) {
  const assert: typeof __node_assert = __node_assert;
  run(() => assert.deepStrictEqual([1, 2], [1, 2]));
  console.log("block alias ok");
}

function drain(iter: ReturnType<Set<number>["values"]>): () => number {
  return () => {
    let total = 0;
    run(() => {
      for (let step = iter.next(); !step.done; step = iter.next()) total += step.value;
    });
    return total;
  };
}
console.log("set iterator", drain(new Set<number>([1, 2, 3]).values())());

function sizeLater(map: Map<string, number>): () => number {
  return () => {
    let n = 0;
    run(() => { n = map.size; });
    return n;
  };
}
console.log("map size", sizeLater(new Map<string, number>([["a", 1], ["b", 2]]))());

function countMap(iter: ReturnType<Map<string, number>["entries"]>): () => number {
  return () => {
    let steps = 0;
    run(() => {
      for (let step = iter.next(); !step.done; step = iter.next()) steps += 1;
    });
    return steps;
  };
}
console.log("map iterator", countMap(new Map<string, number>([["a", 1], ["b", 2]]).entries())());
