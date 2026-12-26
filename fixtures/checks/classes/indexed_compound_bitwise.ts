import { console } from "native:console";

const values: number[] = [255, -1];
let receiverCalls = 0;
let indexCalls = 0;
let rhsCalls = 0;

function receiver(): number[] { receiverCalls++; return values; }
function index(): number { indexCalls++; return 0; }
function mask(): number { rhsCalls++; values[0] = 3; return 15; }
function increment(): number { rhsCalls++; values[0] = 99; return 5; }
function checkState(expectedValue: number, expectedCalls: number, label: string): void {
  if (values[0] !== expectedValue || receiverCalls !== expectedCalls ||
    indexCalls !== expectedCalls || rhsCalls !== expectedCalls) {
    throw new Error(label);
  }
}
function applyBitwise(): void {
  values[0] |= 32;
  values[0] ^= 4;
  values[0] <<= 1;
  values[0] >>= 2;
  values[0] >>>= 1;
  values[1] >>>= 1;
}

const masked = (receiver()[index()] &= mask());
if (masked !== 15) throw new Error("INDEXED_COMPOUND_AND_RESULT");
checkState(15, 1, "INDEXED_COMPOUND_AND");

const added = (receiver()[index()] += increment());
if (added !== 20) throw new Error("INDEXED_COMPOUND_ADD_RESULT");
checkState(20, 2, "INDEXED_COMPOUND_ADD");

const words: string[] = ["ab"];
const joined = (words[0] += "cd");
if (joined !== "abcd" || words[0] !== "abcd") throw new Error("INDEXED_COMPOUND_STRING_ADD");

applyBitwise();
if (values[0] !== 12 || values[1] !== 2147483647) {
  throw new Error("INDEXED_COMPOUND_BITWISE");
}
console.log("INDEXED_COMPOUND_PASS");
