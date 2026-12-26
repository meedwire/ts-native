/**
 * `a && b` / `a || b` evaluate to an operand (never an arithmetic result), and
 * a fractional Number is falsy at 0, -0 and NaN. Covers the operand kinds that
 * miscompiled: string results formatted as numbers, a fractional variable
 * assumed always truthy, and a call result in the return register (x86_64)
 * overwritten by the runtime truthiness helper.
 */
import { console } from "native:console";

function text(value: string): string { return value; }
function fraction(value: number): number { return value; }
let failures = 0;
function expect(label: string, actual: string, wanted: string): void {
  if (actual !== wanted) { failures = failures + 1; console.log("LOGICAL_FAIL " + label + " got=" + actual); }
}

const fallback = text("") || "default";
expect("string-or", "" + fallback, "default");
const kept = text("name") || "default";
expect("string-or-kept", "" + kept, "name");
const second = text("a") && text("b");
expect("string-and", "" + second, "b");
const flag = !(fallback === "x") && true;
expect("boolean-and", "" + flag, "true");
const either = false || fallback === "default";
expect("boolean-or", "" + either, "true");

expect("call-or", "" + (fraction(0.5) || 2), "0.5");
expect("call-or-zero", "" + (fraction(0) || 2), "2");
expect("call-and", "" + (fraction(0.5) && 3), "3");

let zero = 0.5;
zero = zero - 0.5;
expect("zero-or", "" + (zero || 7), "7");
let negativeZero = 0.5;
negativeZero = negativeZero * -0;
expect("negative-zero-or", "" + (negativeZero || 7), "7");
let notANumber = 0.5;
notANumber = notANumber * NaN;
expect("nan-or", "" + (notANumber || 7), "7");
let taken = "none";
if (zero) taken = "zero";
if (notANumber) taken = "nan";
expect("fraction-if", taken, "none");
const quarter = 0.25;
expect("const-fraction-or", "" + (quarter || 7), "0.25");

function inside(value: number, name: string): string {
  const label = name || "anonymous";
  return label + ":" + (value || -1);
}
expect("function-scope", inside(zero, ""), "anonymous:-1");
expect("function-scope-kept", inside(0.75, "x"), "x:0.75");

console.log(failures === 0 ? "LOGICAL_OPERAND_VALUES_PASS" : "LOGICAL_OPERAND_VALUES_FAIL " + failures);
