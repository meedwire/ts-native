import { console } from "native:console";

// `x === 0` narrows x to the literal type 0, which -0 also inhabits: the
// optimizer must not fold x to +0. Nonzero literals stay exact.
function negate(value: number): number { return -value; }
function negativeZero(value: number): boolean { return value === 0 && 1 / value === -Infinity; }
function inverseWhenZero(value: number): number { if (value === 0) return 1 / value; return 0; }
function inverseByCase(value: number): number {
  switch (value) {
    case 0: return 1 / value;
    default: return 0;
  }
}
function doubledFive(value: number): number { if (value === 5) return value * 2; return 0; }

const minusZero = negate(0);
const literalMinusZero = -0;
if (!negativeZero(minusZero) || negativeZero(0)) throw new Error("ZERO_NARROWING_AND");
if (inverseWhenZero(minusZero) !== -Infinity || inverseWhenZero(0) !== Infinity) throw new Error("ZERO_NARROWING_IF");
if (inverseByCase(minusZero) !== -Infinity || inverseByCase(0) !== Infinity) throw new Error("ZERO_NARROWING_SWITCH");
if (1 / literalMinusZero !== -Infinity) throw new Error("ZERO_LITERAL_MINUS");
if (doubledFive(5) !== 10 || doubledFive(4) !== 0) throw new Error("NONZERO_LITERAL_EXACT");
console.log("NUMBER_ZERO_LITERAL_NARROWING_PASS");
