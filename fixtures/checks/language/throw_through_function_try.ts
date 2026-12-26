/**
 * A throw from a callee reaches a try inside another function, runs its finally
 * and its catch, and a rethrow reaches the caller's catch. A function's try keeps
 * its jmp_buf in the frame: on ARMv7 the stack sits above 2^31, where a signed
 * address check once sent every such throw to "uncaught exception".
 */
import "native:string";
import { console } from "native:console";

function fail(label: string): number { throw new Error(label); }
let order = "";
function withFinally(): number {
  try { return fail("FINALLY"); } finally { order = order + "f"; }
}
function withCatch(): number {
  try { return fail("CATCH"); } catch (error) { order = order + "c"; throw error; }
}
function nested(): string {
  try {
    try { fail("INNER"); } finally { order = order + "i"; }
  } catch (error) { return error instanceof Error ? error.message : "?"; }
  return "none";
}
let first = "none";
try { withFinally(); } catch (error) { first = error instanceof Error ? error.message : "?"; }
let second = "none";
try { withCatch(); } catch (error) { second = error instanceof Error ? error.message : "?"; }
const third = nested();
const pass = first === "FINALLY" && second === "CATCH" && third === "INNER" && order === "fci";
console.log(pass ? "THROW_THROUGH_FUNCTION_TRY_PASS" : "THROW_THROUGH_FUNCTION_TRY_FAIL " + first + " " + second + " " + third + " " + order);
