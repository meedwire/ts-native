import { console } from "native:console";
import { foreign, type ptr, type usize } from "native:ffi";
import { u32 as word, type U32 } from "native:u32";

const libc = foreign.lib("c");
const allocate = libc.fn<(size: usize) => ptr>("malloc");
const release = libc.fn<(address: ptr) => void>("free");

function expect(actual: number, expected: number, name: string): void {
  if (actual !== expected) throw new Error("U32_" + name);
}

function expectRejected(value: number, name: string): void {
  let rejected = false;
  try { word.from(value); }
  catch (error) {
    if (!(error instanceof Error) || error.message !== "NATIVE_U32_RANGE") throw error;
    rejected = true;
  }
  if (!rejected) throw new Error("U32_ACCEPTED_" + name);
}

function ordinaryAdd(left: number, right: number): number { return left + right; }
function shadow(u32: { add(left: number, right: number): number }): number {
  return u32.add(2, 3);
}

/** Cost canary: this body contains only u32 operations on already checked words. */
function hotCore(left: U32, right: U32): U32 {
  const mixed = word.xor(word.mul(left, right), word.and(left, right));
  return word.add(mixed, word.ushr(right, left));
}

/** Narrow memory canary: every secret-shaped word remains on the inline lane. */
function hotMemory(address: ptr, value: U32): U32 {
  word.store8(address, 0, value);
  word.store16(address, 2, value);
  return word.add(word.load8(address, 0), word.load16(address, 2));
}

/** The nested load/value must not recycle the destination address register. */
function hotNestedStore(address: ptr, zero: U32, mask: U32): U32 {
  word.store8(address, zero, word.and(word.load8(address, zero), mask));
  return word.load8(address, zero);
}

function exercise(left: U32, right: U32): void {
  const zero = word.from(0);
  const one = word.from(1);
  expect(word.to(word.add(left, right)), 0, "ADD_WRAP");
  expect(word.to(word.sub(zero, one)), 0xffffffff, "SUB_WRAP");
  expect(word.to(word.mul(left, left)), 1, "MUL_WRAP");
  expect(word.to(word.and(left, right)), 1, "AND");
  expect(word.to(word.or(left, right)), 0xffffffff, "OR");
  expect(word.to(word.xor(left, right)), 0xfffffffe, "XOR");
  expect(word.to(word.shl(right, word.from(31))), 0x80000000, "SHL_31");
  expect(word.to(word.shl(right, word.from(32))), 1, "SHL_32");
  expect(word.to(word.ushr(word.from(0x80000000), word.from(31))), 1, "USHR_31");
  expect(word.to(word.ushr(left, word.from(32))), 0xffffffff, "USHR_32");
  if (!word.eq(left, left) || word.eq(left, right) || !word.lt(right, left) ||
    !word.le(right, left) || !word.gt(left, right) || !word.ge(left, right)) {
    throw new Error("U32_UNSIGNED_COMPARE");
  }
}

const left = word.from(0xffffffff);
const right = word.from(1);
exercise(left, right);
expect(word.to(hotCore(left, right)), 0xfffffffe, "HOT_CORE");
expect(shadow({ add: ordinaryAdd }), 5, "SHADOW_NOT_INTRINSIC");
const storage = allocate(8);
if (storage === 0) throw new Error("U32_OOM");
try {
  word.store(storage, 0, left);
  word.store(storage, 4, right);
  expect(word.to(word.load(storage, 0)), 0xffffffff, "LOAD_0");
  expect(word.to(word.load(storage, 4)), 1, "LOAD_4");
  expect(word.to(hotMemory(storage, left)), 0x100fe, "NARROW_MEMORY");
  expect(word.to(word.load8(storage, 0)), 0xff, "LOAD8_ZERO_EXTEND");
  expect(word.to(word.load16(storage, 2)), 0xffff, "LOAD16_ZERO_EXTEND");
  expect(word.to(word.load8(storage, 0)), 0xff, "NESTED_STORE_BEFORE");
  expect(word.to(hotNestedStore(storage, word.from(0), word.from(248))), 248, "NESTED_STORE_AFTER");
} finally { release(storage); }
expectRejected(-1, "NEGATIVE");
expectRejected(4294967296, "OVERFLOW");
expectRejected(1.5, "FRACTION");
expectRejected(NaN, "NAN");
expectRejected(Infinity, "POSITIVE_INFINITY");
expectRejected(-Infinity, "NEGATIVE_INFINITY");
expect(word.to(word.from(-0)), 0, "NEGATIVE_ZERO");
console.log("NATIVE_U32_PASS");
