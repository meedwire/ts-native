import "native:string";
import { console } from "native:console";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { wipe } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";

function rethrowWithFinally(storage: Bytes): void {
  try { throw new Error("RSA_CT_CANARY_INNER"); }
  catch (error) { throw error; }
  finally { wipe(storage); }
}
function replaceInCatch(storage: Bytes): void {
  try { throw new Error("RSA_CT_CANARY_OLD"); }
  catch { throw new Error("RSA_CT_CANARY_CATCH_NEW"); }
  finally { wipe(storage); }
}
function replaceInFinally(storage: Bytes): void {
  try { throw new Error("RSA_CT_CANARY_OLD"); }
  catch { throw new Error("RSA_CT_CANARY_CATCH_NEW"); }
  finally { wipe(storage); throw new Error("RSA_CT_CANARY_FINALLY_NEW"); }
}
function throwFromCallee(): void { throw new Error("RSA_CT_CANARY_CALLEE"); }
function calleeFromCatch(storage: Bytes): void {
  try { throw new Error("RSA_CT_CANARY_OLD"); }
  catch { throwFromCallee(); }
  finally { wipe(storage); }
}
function nestedFinally(inner: Bytes, outer: Bytes): void {
  try { replaceInCatch(inner); }
  finally { wipe(outer); }
}
function expectError(action: () => void, expected: string): void {
  let matched = false;
  try { action(); }
  catch (error) {
    if (error instanceof Error && error.message === expected) matched = true;
    else throw error;
  }
  if (!matched) throw new Error("RSA_CT_CANARY_EXPECTED_" + expected);
}
function ownedByte(): Bytes {
  const value = new Bytes(1);
  value.push(137);
  return value;
}

const original = ownedByte();
expectError(() => rethrowWithFinally(original), "RSA_CT_CANARY_INNER");
if (original.data !== 0) throw new Error("RSA_CT_CANARY_ORIGINAL_NOT_WIPED");
const replaced = ownedByte();
expectError(() => replaceInCatch(replaced), "RSA_CT_CANARY_CATCH_NEW");
if (replaced.data !== 0) throw new Error("RSA_CT_CANARY_CATCH_NOT_WIPED");
const overwritten = ownedByte();
expectError(() => replaceInFinally(overwritten), "RSA_CT_CANARY_FINALLY_NEW");
if (overwritten.data !== 0) throw new Error("RSA_CT_CANARY_FINALLY_NOT_WIPED");
const callee = ownedByte();
expectError(() => calleeFromCatch(callee), "RSA_CT_CANARY_CALLEE");
if (callee.data !== 0) throw new Error("RSA_CT_CANARY_CALLEE_NOT_WIPED");
const inner = ownedByte();
const outer = ownedByte();
expectError(() => nestedFinally(inner, outer), "RSA_CT_CANARY_CATCH_NEW");
if (inner.data !== 0 || outer.data !== 0) throw new Error("RSA_CT_CANARY_NESTED_NOT_WIPED");
console.log("RSA_CT_CANARY_PASS");
