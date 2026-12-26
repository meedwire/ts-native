import { console } from "native:console";

function invoke(callback: () => { body: { length: number } }): number {
  return callback().body.length;
}

function invokeOuter(callback: () => number): number {
  return callback();
}

function evaluate(): number {
  const body = { length: 7 };
  return invoke(() => ({ body }));
}

function evaluateNested(): number {
  const body = { length: 9 };
  return invokeOuter(() => invoke(() => ({ body })));
}

if (evaluate() !== 7) throw new Error("shorthand capture lost its value");
if (evaluateNested() !== 9) throw new Error("nested shorthand capture lost its value");
console.log("CLOSURE_SHORTHAND_OBJECT_CAPTURE_PASS");
