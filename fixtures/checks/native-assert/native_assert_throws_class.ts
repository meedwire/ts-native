// A built-in error constructor used as a value (an argument, an array element,
// compared with ===) is the error prelude's base class; assert.throws with a
// class checks that the error is an instance of it (a native error by its
// built-in index, a subclass of Error by its class chain), and its failure
// message is Node's. Compared with Node.
import { console } from "native:console";
import assert from "native:assert";

class HttpError extends Error {}
const errorTypes = [Error, TypeError, RangeError];
console.log(String(errorTypes.length) + " " + String(errorTypes[1] === TypeError) + " " + String(errorTypes[0] === TypeError));
assert.throws(() => { throw new TypeError("bad"); }, TypeError);
assert.throws(() => { throw new RangeError("range"); }, Error);
assert.throws(() => { throw new HttpError("http"); }, HttpError);
assert.throws(() => { throw new HttpError("http"); }, Error);
const native = new TypeError("x");
console.log(String(native instanceof TypeError) + " " + String(native instanceof RangeError) + " " + String(native instanceof Error));
try {
  assert.throws(() => { throw new TypeError("wrong kind"); }, RangeError);
} catch (error) {
  console.log(error instanceof Error ? error.message : "?");
}
try {
  assert.throws(() => { throw new Error("plain"); }, HttpError);
} catch (error) {
  console.log(error instanceof Error ? error.message : "?");
}
console.log("done");
