import { console } from "native:console";

function requireValue(ok: boolean, label: string): void {
  if (!ok) throw new Error("TRY_CATCH_FINALLY_" + label);
}
function expectError(action: () => void, expected: string): void {
  let matched = false;
  try { action(); }
  catch (error) {
    if (error instanceof Error && error.message === expected) matched = true;
    else throw error;
  }
  requireValue(matched, "EXPECTED_" + expected);
}

let cleanupCount = 0;
function originalRethrow(): void {
  try { throw new Error("ORIGINAL"); }
  catch (error) { throw error; }
  finally { cleanupCount++; }
}
expectError(originalRethrow, "ORIGINAL");
requireValue(cleanupCount === 1, "ORIGINAL_CLEANUP");

function replacedInCatch(): void {
  try { throw new Error("OLD"); }
  catch { throw new Error("CATCH_NEW"); }
  finally { cleanupCount++; }
}
expectError(replacedInCatch, "CATCH_NEW");
requireValue(cleanupCount === 2, "CATCH_CLEANUP");

function replacedInFinally(): void {
  try { throw new Error("OLD"); }
  catch { throw new Error("CATCH_NEW"); }
  finally { cleanupCount++; throw new Error("FINALLY_NEW"); }
}
expectError(replacedInFinally, "FINALLY_NEW");
requireValue(cleanupCount === 3, "FINALLY_PRECEDENCE");

function failInCallee(): void { throw new Error("CALLEE"); }
function calleeFromCatch(): void {
  try { throw new Error("OLD"); }
  catch { failInCallee(); }
  finally { cleanupCount++; }
}
expectError(calleeFromCatch, "CALLEE");
requireValue(cleanupCount === 4, "CALLEE_CLEANUP");

function nested(): void {
  try { replacedInCatch(); }
  finally { cleanupCount++; }
}
expectError(nested, "CATCH_NEW");
requireValue(cleanupCount === 6, "NESTED_CLEANUP");

function handled(): void {
  try { throw new Error("HANDLED"); }
  catch (error) { requireValue(error instanceof Error && error.message === "HANDLED", "HANDLED_VALUE"); }
  finally { cleanupCount++; }
}
handled();
requireValue(cleanupCount === 7, "HANDLED_CLEANUP");

function breakFromCatch(): void {
  for (let i = 0; i < 2; i++) {
    try { throw new Error("BREAK_INNER"); }
    catch { break; }
  }
  throw new Error("AFTER_BREAK");
}
expectError(breakFromCatch, "AFTER_BREAK");

function continueFromCatch(): void {
  for (let i = 0; i < 2; i++) {
    try { throw new Error("CONTINUE_INNER"); }
    catch { continue; }
  }
  throw new Error("AFTER_CONTINUE");
}
expectError(continueFromCatch, "AFTER_CONTINUE");
console.log("TRY_CATCH_RETHROW_FINALLY_PASS");
