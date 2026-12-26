// An error class of a feature runtime (AssertionError of native:assert) extends
// Error: the built-in error base is woven for runtimes too, before them, so the
// program's `instanceof Error` sees it even when no class of the program
// extends Error. Checked against Node.
import assert from "native:assert";
import { console } from "native:console";
import "native:string";

try {
  assert.strictEqual(1, 2);
} catch (error) {
  console.log("instanceof Error " + (error instanceof Error));
  if (error instanceof Error) {
    console.log("name " + error.name);
    console.log("first line " + error.message.split("\n")[0]);
  }
  console.log("instanceof AssertionError " + (error instanceof assert.AssertionError));
}

try {
  assert.ok(false, "custom message");
} catch (error) {
  if (error instanceof Error) console.log(error.name + ": " + error.message);
}
console.log("NATIVE_ASSERT_ERROR_IS_ERROR_DONE");
