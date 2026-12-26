import { console } from "native:console";

function verify(value: number, expected: number): void {
  if (Math.floor(value) !== expected) throw new Error("MATH_FLOOR_VALUE");
}
verify(1.9, 1); verify(-1.1, -2); verify(-1, -1); verify(0, 0);
verify(4294967295.75, 4294967295); verify(1099511627776.75, 1099511627776);
verify(Infinity, Infinity); verify(-Infinity, -Infinity);
const nan = Math.floor(NaN);
if (nan === nan) throw new Error("MATH_FLOOR_NAN");
if (1 / Math.floor(-0) !== -Infinity) throw new Error("MATH_FLOOR_NEGATIVE_ZERO");
if (1 / Math.floor(0) !== Infinity) throw new Error("MATH_FLOOR_POSITIVE_ZERO");
function negate(value: number): number { return -value; }
if (1 / negate(0) !== -Infinity || 1 / negate(-0) !== Infinity) throw new Error("NUMBER_NEG_ZERO");
if (negate(1.5) !== -1.5 || negate(-Infinity) !== Infinity) throw new Error("NUMBER_NEG_BOXED");
function shadowGlobals(Infinity: number, NaN: number): number { return Infinity + NaN; }
if (shadowGlobals(1, 2) !== 3) throw new Error("NUMBER_GLOBAL_SHADOW");

function shadowed(Math: { floor: (value: number) => number }): number { return Math.floor(10.2); }
if (shadowed({ floor: (value: number) => value + 1 }) !== 11.2) throw new Error("MATH_FLOOR_SHADOW");
function remainder(value: number, divisor: number): number { return value % divisor; }
if (remainder(9007199254740991, 16) !== 15) throw new Error("NUMBER_MOD_SAFE_LIMIT");
if (remainder(65521, 65521) !== 0) throw new Error("NUMBER_MOD_EQUAL");
if (remainder(37, 65521) !== 37) throw new Error("NUMBER_MOD_SMALL");
if (remainder(5.5, 2) !== 1.5) throw new Error("NUMBER_MOD_FRACTION");
if (remainder(9007199254740991, 2.25) !== 1.75) throw new Error("NUMBER_MOD_ROUNDED_PRODUCT");
if (remainder(-9007199254740991, -2.25) !== -1.75) throw new Error("NUMBER_MOD_NEG_ROUNDED_PRODUCT");
if (remainder(1e100, 3) !== 1) throw new Error("NUMBER_MOD_WIDE_EXPONENTS");
const invalidRemainder = remainder(7, 0);
if (invalidRemainder === invalidRemainder) throw new Error("NUMBER_MOD_ZERO_DIVISOR");
if (1 / remainder(-0, 1) !== -Infinity) throw new Error("NUMBER_MOD_NEG_ZERO");
if (1 / remainder(-4, 2) !== -Infinity) throw new Error("NUMBER_MOD_NEG_EXACT");
if (1 / remainder(4, -2) !== Infinity) throw new Error("NUMBER_MOD_POS_EXACT");
const minutes = negate(0) / 60;
if (1 / (minutes - remainder(minutes, 1)) !== Infinity) throw new Error("NUMBER_ZERO_SUBTRACTION");
if (`${negate(0)}` !== "0") throw new Error("NUMBER_ZERO_STRING");
console.log("NUMBER_MATH_FLOOR_PASS");
