// assert.match/doesNotMatch and RegExp validators of assert.throws (against String(error), and
// as a property of an object validator), with Node's messages.
import assert from "native:assert";
import { console } from "native:console";
import "native:string";
assert.match("HTTP/1.1 200 OK", /^HTTP\/1\.1 200/);
assert.doesNotMatch("abc", /\d/);
assert.throws(() => { throw new TypeError("Invalid value 42"); }, /^TypeError: Invalid value \d+$/);
assert.throws(() => { throw new RangeError("out of range: 7"); }, { name: "RangeError", message: /range: \d/ });
try {
  assert.match("nope", /yes/);
} catch (error) {
  if (error instanceof Error) console.log(error.name + " | " + error.message.split("\n")[0]);
}
try {
  assert.throws(() => { throw new Error("x"); }, /y/);
} catch (error) {
  if (error instanceof Error) console.log(error.name + " | " + error.message.split("\n")[0]);
}
console.log("NATIVE_ASSERT_MATCH_DONE");
