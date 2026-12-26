import { console } from "native:console";

const name = "Fernanda";
let calls = 0;

function maybeName(present: boolean) {
  if (present) return name;
}

function noReturn() { calls++; }

function bareReturn(present: boolean) {
  if (present) return name;
  return;
}

function bareTryReturn() {
  try { return; } catch { return name; }
}

function requiredName() { return name; }
function requiredNumber() { return 1.5; }

function stringCallThroughTry() {
  try { return requiredName(); } catch { return "caught"; }
}

function numberCallThroughTry() {
  try { return requiredNumber(); } catch { return -1; }
}

function returnThroughFinally(present: boolean) {
  try {
    if (present) return name;
    return;
  } finally {
    calls++;
  }
}

if (maybeName(false) !== undefined) throw new Error("implicit return must be undefined");
if (maybeName(true) !== name) throw new Error("explicit return value changed");
if (noReturn() !== undefined) throw new Error("void fallthrough must be undefined");
if (bareReturn(false) !== undefined) throw new Error("bare return must be undefined");
if (bareReturn(true) !== name) throw new Error("explicit return before bare return changed");
if (bareTryReturn() !== undefined) throw new Error("bare return lost during try cleanup");
if (stringCallThroughTry() !== name) throw new Error("string call return lost during try cleanup");
if (numberCallThroughTry() !== 1.5) throw new Error("Number call return lost during try cleanup");
if (returnThroughFinally(false) !== undefined) throw new Error("bare return lost across finally");
if (returnThroughFinally(true) !== name) throw new Error("explicit return lost across finally");
if (calls !== 3) throw new Error("return side effects changed");
console.log("FUNCTION_IMPLICIT_UNDEFINED_RETURN_PASS");
