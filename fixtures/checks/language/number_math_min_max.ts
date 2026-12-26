import { console } from "native:console";

function same(actual: number, expected: number, code: string): void {
  if (actual !== expected) throw new Error(code);
}
function isNaNValue(value: number): boolean { return value !== value; }
function negativeZero(value: number): boolean { return value === 0 && 1 / value === -Infinity; }
function positiveZero(value: number): boolean { return value === 0 && 1 / value === Infinity; }
function negate(value: number): number { return -value; }
function min2(a: number, b: number): number { return Math.min(a, b); }
function max2(a: number, b: number): number { return Math.max(a, b); }

same(Math.min(), Infinity, "MATH_MIN_EMPTY");
same(Math.max(), -Infinity, "MATH_MAX_EMPTY");
same(Math.min(3), 3, "MATH_MIN_ONE");
same(Math.min(2048, 1025), 1025, "MATH_MIN_INT");
same(Math.min(1, 2, 3), 1, "MATH_MIN_THREE");
same(Math.min(3, -1.5, 2), -1.5, "MATH_MIN_FLOAT");
same(Math.max(3, -1.5, 7.25), 7.25, "MATH_MAX_FLOAT");
same(min2(4294967296, 1.5), 1.5, "MATH_MIN_WIDE");
same(min2(-Infinity, 0), -Infinity, "MATH_MIN_NEG_INF");
same(max2(Infinity, 0), Infinity, "MATH_MAX_INF");

if (!isNaNValue(Math.min(NaN))) throw new Error("MATH_MIN_NAN_ONE");
if (!isNaNValue(min2(1, NaN)) || !isNaNValue(min2(NaN, 1))) throw new Error("MATH_MIN_NAN");
if (!isNaNValue(max2(1, NaN)) || !isNaNValue(max2(NaN, 1))) throw new Error("MATH_MAX_NAN");
if (!isNaNValue(Math.min(1, NaN, 0)) || !isNaNValue(Math.max(1, NaN, 0))) throw new Error("MATH_NAN_MIDDLE");

const minusZero = negate(0);
if (!negativeZero(min2(0, minusZero)) || !negativeZero(min2(minusZero, 0))) throw new Error("MATH_MIN_SIGNED_ZERO");
if (!positiveZero(max2(0, minusZero)) || !positiveZero(max2(minusZero, 0))) throw new Error("MATH_MAX_SIGNED_ZERO");
if (!negativeZero(Math.min(-0, 0)) || !positiveZero(Math.max(-0, 0))) throw new Error("MATH_LITERAL_SIGNED_ZERO");

let order = "";
function tick(name: string, value: number): number { order += name; return value; }
same(Math.min(tick("a", 5), tick("b", 2), tick("c", 9)), 2, "MATH_MIN_ORDER_VALUE");
same(Math.max(tick("d", 5), tick("e", 2), tick("f", 9)), 9, "MATH_MAX_ORDER_VALUE");
if (order !== "abcdef") throw new Error("MATH_ARGUMENT_ORDER");

function publicPrimeLimbCount(modulusBits: number): number {
  return Math.ceil(Math.min(2048, modulusBits - 1023) / 16);
}
same(publicPrimeLimbCount(2048), 65, "MATH_MIN_CEIL_2048");
same(publicPrimeLimbCount(3000), 124, "MATH_MIN_CEIL_3000");
same(publicPrimeLimbCount(4096), 128, "MATH_MIN_CEIL_4096");

function shadowed(Math: { min: (a: number, b: number) => number }): number { return Math.min(1, 2); }
same(shadowed({ min: (a: number, b: number) => a + b }), 3, "MATH_MIN_SHADOW");
console.log("NUMBER_MATH_MIN_MAX_PASS");
