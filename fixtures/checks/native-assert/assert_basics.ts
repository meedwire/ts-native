import assert from "native:assert";
import { console } from "native:console";
import "native:string";

// Node's assert: passing checks are silent, failing ones throw AssertionError
// with Node's code, operator and message. Checked against Node.

function failure(block: () => void): string {
  try {
    block();
  } catch (error) {
    if (error instanceof assert.AssertionError) return error.code + " " + error.operator + " " + error.name;
    return "other error";
  }
  return "no error";
}

assert(true);
assert.ok(1);
assert.equal(1, "1");
assert.strictEqual(2, 2);
assert.notStrictEqual(1, "1");
assert.deepStrictEqual({ a: [1, 2], b: { c: "x" } }, { a: [1, 2], b: { c: "x" } });
assert.deepEqual({ n: 1 }, { n: "1" });
assert.notDeepStrictEqual({ n: 1 }, { n: "1" });
assert.strict.equal(3, 3);
console.log("passing checks ok");

console.log("ok " + failure((): void => assert.ok(0)));
console.log("strictEqual " + failure((): void => assert.strictEqual(1, 2)));
console.log("strict.equal " + failure((): void => assert.strict.equal(1, "1")));
console.log("deepStrictEqual " + failure((): void => assert.deepStrictEqual({ a: 1 }, { a: 2 })));
console.log("fail " + failure((): void => assert.fail("boom")));
console.log("NaN " + failure((): void => assert.strictEqual(NaN, NaN)));

function throwsTyped(): void {
  const error = new TypeError("bad path");
  throw error;
}
assert.throws(throwsTyped, { name: "TypeError", message: "bad path" });
console.log("throws object " + failure((): void => assert.throws(throwsTyped, { name: "RangeError" })));
console.log("throws missing " + failure((): void => assert.throws((): void => {})));
assert.throws(throwsTyped, (error: unknown): boolean => error instanceof TypeError);
assert.doesNotThrow((): void => {});
assert.ifError(null);
assert.ifError(undefined);
console.log("ifError " + failure((): void => assert.ifError(new Error("unwanted"))));

let message = "";
try {
  assert.strictEqual("a", "b");
} catch (error) {
  if (error instanceof assert.AssertionError) message = error.message;
}
console.log("message " + (message === "Expected values to be strictly equal:\n\n'a' !== 'b'\n"));
console.log("ASSERT_BASICS_DONE");
