import { console } from "native:console";

let breakCleanup = 0;
for (let index = 0; index < 2; index++) {
  try { throw new Error("BREAK"); }
  catch { break; }
  finally { breakCleanup++; }
}

let continueCleanup = 0;
for (let index = 0; index < 2; index++) {
  try { throw new Error("CONTINUE"); }
  catch { continue; }
  finally { continueCleanup++; }
}

let nestedOrder = 0;
for (let index = 0; index < 1; index++) {
  try {
    try { throw new Error("NESTED"); }
    catch { break; }
    finally { nestedOrder = nestedOrder * 10 + 1; }
  } finally { nestedOrder = nestedOrder * 10 + 2; }
}

let containedCleanup = 0;
try { throw new Error("CONTAINED"); }
catch {
  for (let index = 0; index < 3; index++) {
    if (index === 0) continue;
    if (index === 1) break;
  }
  if (containedCleanup !== 0) throw new Error("CATCH_INNER_LOOP_EARLY_FINALLY");
} finally { containedCleanup++; }
if (containedCleanup !== 1) throw new Error("CATCH_INNER_LOOP_FINAL_FINALLY");

let overrideMessage = "";
try {
  for (let index = 0; index < 1; index++) {
    try { throw new Error("OVERRIDDEN"); }
    catch { break; }
    finally { throw new Error("FINALLY_OVERRIDES_BREAK"); }
  }
} catch (error) {
  if (error instanceof Error) overrideMessage = error.message;
  else throw error;
}
if (overrideMessage !== "FINALLY_OVERRIDES_BREAK") throw new Error("CATCH_FINALLY_PRECEDENCE");

console.log("BREAK_CLEANUP=" + breakCleanup);
console.log("CONTINUE_CLEANUP=" + continueCleanup);
console.log("NESTED_ORDER=" + nestedOrder);
console.log("CONTAINED_CLEANUP=" + containedCleanup);
if (breakCleanup !== 1) throw new Error("CATCH_BREAK_SKIPPED_FINALLY");
if (continueCleanup !== 2) throw new Error("CATCH_CONTINUE_SKIPPED_FINALLY");
if (nestedOrder !== 12) throw new Error("CATCH_NESTED_FINALLY_ORDER");
console.log("TRY_CATCH_JUMP_FINALLY_PASS");
