/**
 * `new Error(expr)` keeps a non-literal message and evaluates it exactly once.
 * The message used to be replaced by "Error" and the expression dropped, side
 * effects included.
 */
import "native:string";
import { console } from "native:console";

function make(label: string): Error { return new Error(label); }
function fail(label: string): number { throw new Error(label); }
let calls = 0;
function describe(): string { calls = calls + 1; return "D" + calls; }
const text = "VARIABLE";
let failures = 0;
function expect(label: string, actual: string, wanted: string): void {
  if (actual !== wanted) { failures = failures + 1; console.log("ERROR_MESSAGE_FAIL " + label + " got=" + actual); }
}
expect("literal", new Error("LITERAL").message, "LITERAL");
expect("variable", new Error(text).message, "VARIABLE");
expect("parameter", make("PARAM").message, "PARAM");
let thrown = "none";
try { fail("THROWN"); } catch (error) { thrown = error instanceof Error ? error.message : "?"; }
expect("thrown", thrown, "THROWN");
let concatenated = "none";
try { throw new Error("A" + text + 7); } catch (error) { concatenated = error instanceof Error ? error.message : "?"; }
expect("concatenated", concatenated, "AVARIABLE7");
let once = "none";
try { throw new Error(describe()); } catch (error) { once = error instanceof Error ? error.message : "?"; }
expect("side-effect", once + " calls=" + calls, "D1 calls=1");
console.log(failures === 0 ? "ERROR_DYNAMIC_MESSAGE_PASS" : "ERROR_DYNAMIC_MESSAGE_FAIL " + failures);
