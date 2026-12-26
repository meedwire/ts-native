import "native:string";
import { console } from "native:console";
import { abi, foreign, type i32, type usize } from "native:ffi";

// A C caller hands an abi.c export full machine words and reads one back. The
// entry boxes a word that does not fit a tagged int as a Number (ARMv7 keeps 29
// bits; a pthread worker got `arg & 0x1fffffff`), and a usize/pointer return is
// converted back to the word (it returned the tagged bits on every target, and
// on x86_64 a temp overwrote %rax first). Called through its own address,
// exactly as C would, with no dependence on where ASLR puts memory.

function wordEcho(value: usize): usize {
  return value;
}
abi.c(wordEcho);

function wordPlusOne(value: usize): usize {
  return value + 1;
}
abi.c(wordPlusOne);

function signedEcho(value: i32): i32 {
  return value;
}
abi.c(signedEcho);

function signedHalf(value: i32): i32 {
  return value / 2;
}
abi.c(signedHalf);

function flagNot(value: boolean): boolean {
  return !value;
}
abi.c(flagNot);

const callWord = foreign.indirect<(value: usize) => usize>();
const callFlag = foreign.indirect<(value: boolean) => boolean>();
const flagNotAddress = foreign.addressOf(flagNot);
const callSigned = foreign.indirect<(value: i32) => i32>();
const wordEchoAddress = foreign.addressOf(wordEcho);
const wordPlusOneAddress = foreign.addressOf(wordPlusOne);
const signedEchoAddress = foreign.addressOf(signedEcho);
const signedHalfAddress = foreign.addressOf(signedHalf);

let failures = 0;
function expect(label: string, got: number, want: number): void {
  if (got !== want) {
    failures = failures + 1;
    console.log("ABI_C_WORD_MISMATCH " + label + " got=" + got + " want=" + want);
  }
}

const words: number[] = [0, 7, 268435455, 268435456, 536870913, 2147483648, 3964591176, 4294967295];
for (let i = 0; i < words.length; i++) {
  const value = words[i]!;
  expect("echo " + value, callWord(wordEchoAddress, value), value);
  if (value < 4294967295) expect("plus-one " + value, callWord(wordPlusOneAddress, value), value + 1);
}

const signed: number[] = [0, -1, 268435455, -268435456, 268435456, -268435457, 2147483647, -2147483648];
for (let i = 0; i < signed.length; i++) {
  const value = signed[i]!;
  expect("i32 echo " + value, callSigned(signedEchoAddress, value), value);
}
expect("i32 half", callSigned(signedHalfAddress, 1073741824), 536870912);
expect("i32 half negative", callSigned(signedHalfAddress, -1073741824), -536870912);

if (callFlag(flagNotAddress, true) !== false) {
  failures = failures + 1;
  console.log("ABI_C_WORD_MISMATCH flag-not true");
}
if (callFlag(flagNotAddress, false) !== true) {
  failures = failures + 1;
  console.log("ABI_C_WORD_MISMATCH flag-not false");
}

console.log("failures=" + failures);
if (failures === 0) console.log("ABI_C_WORD_PARAMS_PASS");
