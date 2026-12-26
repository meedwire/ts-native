import { console } from "native:console";
import { stringSlice as rawSlice, stringCharCodeAt as rawCode } from "native:string";

function expectText(actual: string, expected: string): void {
  if (actual !== expected) throw new Error("NUMERIC_SLICE");
}
function negativeZero(value: number): number { return value % 2; }
const zero = negativeZero(-4);
if (1 / zero !== -Infinity) throw new Error("NUMBER_SIGNED_ZERO");
const text = "abcd";
expectText(rawSlice(text, zero, 2), "ab");
expectText(rawSlice(text, 0.9, 2.9), "ab");
expectText(rawSlice(text, 0, zero), "");
expectText(text.slice(zero, 1), "a");
expectText(text.slice(zero, 2), "ab");
expectText(text.slice(-0.9, 1.9), "a");
expectText(text.slice(0.9, 2.9), "ab");
expectText(text.slice(-1.5), "d");
expectText(text.slice(-3.7, -1.2), "bc");
expectText(text.slice(-0.9, 2.9), "ab");
expectText(text.slice(1, NaN), "");
expectText(text.slice(NaN, 2), "ab");
expectText(text.slice(Infinity), "");
expectText(text.slice(-Infinity), "abcd");
expectText(text.slice(1, Infinity), "bcd");
expectText(text.slice(0, -Infinity), "");
expectText(text.slice(0), "abcd");
expectText(text.slice(), "abcd");
expectText(text.slice(100), "");
expectText(text.slice(-100, 100), "abcd");
let valueCalls = 0;
let startCalls = 0;
let endCalls = 0;
function valueOnce(): string { valueCalls++; return text; }
function startOnce(): number { startCalls++; return negativeZero(-6); }
function endOnce(): number { endCalls++; return 2.9; }
expectText(rawSlice(valueOnce(), startOnce(), endOnce()), "ab");
if (valueCalls !== 1 || startCalls !== 1 || endCalls !== 1) throw new Error("SLICE_SINGLE_EVALUATION");
if (text.byteAt(zero) !== 97 || text.byteAt(0) !== 97) throw new Error("BYTE_SIGNED_ZERO");
if (rawCode(text, zero) !== 97 || rawCode(text, 0) !== 97) throw new Error("CODE_SIGNED_ZERO");
if (text.charCodeAt(zero) !== 97 || text.charAt(zero) !== "a") throw new Error("METHOD_SIGNED_ZERO");
if (text.byteAt(1) !== 98 || rawCode(text, 1) !== 98) throw new Error("INTEGER_INDEX");
for (const index of [0.5, -0.5, NaN, Infinity, -Infinity, -1, 100]) {
  const byte = text.byteAt(index);
  const code = rawCode(text, index);
  if (byte === byte || code === code) throw new Error("NONINTEGER_INDEX_ACCEPTED");
}
const emptyByte = "".byteAt(zero);
const emptyCode = rawCode("", zero);
if (emptyByte === emptyByte || emptyCode === emptyCode) throw new Error("EMPTY_INDEX_ACCEPTED");
if (1 / zero !== -Infinity) throw new Error("NUMBER_SIGNED_ZERO_CHANGED");
console.log("NATIVE_STRING_NUMERIC_SLICE_PASS");
