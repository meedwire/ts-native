/** Differential fixture for the isolated variable-width raw RSA kernels. */
import { console } from "native:console";
import { foreign, type i32, type ptr } from "native:ffi";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { copyBytes, fromHex, zeroBytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto";
import { modPowRaw, montgomeryRaw } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/tls/rsa-montgomery-raw";

const callMontgomery = foreign.indirect<(
  a: ptr, b: ptr, modulus: ptr, output: ptr, workspace: ptr, length: i32,
) => void>();
const callModPow = foreign.indirect<(
  base: ptr, exponent: ptr, exponentLength: i32, modulus: ptr,
  radixSquared: ptr, output: ptr, arena: ptr, length: i32,
) => void>();
const montgomeryAddress = foreign.addressOf(montgomeryRaw);
const modPowAddress = foreign.addressOf(modPowRaw);

function ownedFromHex(hex: string): Bytes {
  const parsed = fromHex(hex);
  try { return copyBytes(parsed, 0, -1, "erase"); }
  finally { parsed.close(); }
}

function expectBytes(actual: Bytes, expected: Bytes, name: string): void {
  if (actual.length !== expected.length) throw new Error(name + "_LENGTH");
  for (let i = 0; i < actual.length; i++) {
    if (actual.at(i) !== expected.at(i)) throw new Error(name + "_VALUE");
  }
}

export function runMontgomeryCandidate(aHex: string, bHex: string, modulusHex: string,
  expectedHex: string, length: number): void {
  const a = ownedFromHex(aHex);
  const b = ownedFromHex(bHex);
  const modulus = ownedFromHex(modulusHex);
  const expected = ownedFromHex(expectedHex);
  const output = zeroBytes(length * 2, "erase");
  const workspace = zeroBytes(length * 4 + 4, "erase");
  try {
    if (a.length !== length * 2 || b.length !== length * 2 ||
      modulus.length !== length * 2 || expected.length !== length * 2 ||
      (modulus.at(0) & 1) === 0) throw new Error("RSA_MONTGOMERY_CANDIDATE_INPUT");
    callMontgomery(montgomeryAddress, a.data, b.data, modulus.data,
      output.data, workspace.data, length);
    expectBytes(output, expected, "RSA_MONTGOMERY_CANDIDATE");
  } finally {
    workspace.close(); output.close(); expected.close(); modulus.close(); b.close(); a.close();
  }
  console.log("RSA_MONTGOMERY_CANDIDATE_PASS");
}

export function runModPowCandidate(baseHex: string, exponentHex: string, modulusHex: string,
  r2Hex: string, expectedHex: string, length: number): void {
  const base = ownedFromHex(baseHex);
  const exponent = ownedFromHex(exponentHex);
  const modulus = ownedFromHex(modulusHex);
  const r2 = ownedFromHex(r2Hex);
  const expected = ownedFromHex(expectedHex);
  const output = zeroBytes(length * 2, "erase");
  const arena = zeroBytes(length * 42 + 4, "erase");
  try {
    if (base.length !== length * 2 || modulus.length !== length * 2 ||
      r2.length !== length * 2 || expected.length !== length * 2 ||
      (modulus.at(0) & 1) === 0) throw new Error("RSA_MODPOW_CANDIDATE_INPUT");
    callModPow(modPowAddress, base.data, exponent.data, exponent.length,
      modulus.data, r2.data, output.data, arena.data, length);
    expectBytes(output, expected, "RSA_MODPOW_CANDIDATE");
  } finally {
    arena.close(); output.close(); expected.close(); r2.close(); modulus.close();
    exponent.close(); base.close();
  }
  console.log("RSA_MODPOW_CANDIDATE_PASS");
}
