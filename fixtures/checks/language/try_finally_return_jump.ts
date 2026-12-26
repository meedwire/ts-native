import { console } from "native:console";

let breakCleanup = 0;
function breakOverridesReturn(): number {
  for (let index = 0; index < 1; index++) {
    try { return 7; }
    finally { breakCleanup++; break; }
  }
  return 9;
}
const breakValue = breakOverridesReturn();

let continueCleanup = 0;
function continueOverridesReturn(): number {
  for (let index = 0; index < 2; index++) {
    try { return 7; }
    finally { continueCleanup++; continue; }
  }
  return 9;
}
const continueValue = continueOverridesReturn();
console.log("RETURN_BREAK_VALUE=" + breakValue);
console.log("RETURN_BREAK_CLEANUP=" + breakCleanup);
console.log("RETURN_CONTINUE_VALUE=" + continueValue);
console.log("RETURN_CONTINUE_CLEANUP=" + continueCleanup);
if (breakValue !== 9 || breakCleanup !== 1) throw new Error("RETURN_FINALLY_BREAK");
if (continueValue !== 9 || continueCleanup !== 2) throw new Error("RETURN_FINALLY_CONTINUE");

console.log("TRY_FINALLY_RETURN_JUMP_PASS");
