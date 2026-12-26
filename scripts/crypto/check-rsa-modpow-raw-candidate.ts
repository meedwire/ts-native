/** Variable-width raw RSA arithmetic, isolated until full signer gates pass. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch, nativeFunctionSymbol } from "../network/native-network-build";

function littleEndianHex(value: bigint, bytes: number): string {
  assert.ok(value >= 0n && value < (1n << BigInt(bytes * 8)));
  const output = Buffer.alloc(bytes);
  for (let i = 0; i < bytes; i++) {
    output[i] = Number(value & 255n);
    value >>= 8n;
  }
  return output.toString("hex");
}
function bigEndianHex(value: bigint, bytes: number): string {
  assert.ok(value >= 0n && value < (1n << BigInt(bytes * 8)));
  return value.toString(16).padStart(bytes * 2, "0");
}
function modularInverse(value: bigint, modulus: bigint): bigint {
  let previousR = modulus;
  let remainder = value % modulus;
  let previousT = 0n;
  let coefficient = 1n;
  while (remainder !== 0n) {
    const quotient = previousR / remainder;
    [previousR, remainder] = [remainder, previousR - quotient * remainder];
    [previousT, coefficient] = [coefficient, previousT - quotient * coefficient];
  }
  assert.equal(previousR, 1n);
  return (previousT % modulus + modulus) % modulus;
}
function modularPow(base: bigint, exponent: bigint, modulus: bigint): bigint {
  let result = 1n;
  let power = base % modulus;
  while (exponent > 0n) {
    if ((exponent & 1n) !== 0n) result = result * power % modulus;
    power = power * power % modulus;
    exponent >>= 1n;
  }
  return result;
}
function body(assembly: string, name: string): string {
  const start = assembly.indexOf(`  ${nativeFunctionSymbol(assembly, name)}:\n`);
  assert.ok(start >= 0, `RSA_RAW_CANDIDATE_SYMBOL_${name}`);
  const end = assembly.indexOf("\n  .globl ", start + 1);
  return assembly.slice(start, end < 0 ? assembly.length : end);
}

const directory = resolve("out/network-modules/rsa-modpow-raw-candidate");
mkdirSync(directory, { recursive: true });
const calls: string[] = [];
let montgomeryCount = 0;
let modPowCount = 0;
for (const limbs of [16, 64, 128, 256]) {
  const bytes = limbs * 2;
  const radix = 1n << BigInt(limbs * 16);
  const modulus = radix - BigInt(limbs * 2 + 61); // odd, full-width
  const a = modulus - 2n;
  const b = modulus - 3n;
  const inverseRadix = modularInverse(radix, modulus);
  const expectedProduct = a * b * inverseRadix % modulus;
  calls.push(`runMontgomeryCandidate("${littleEndianHex(a, bytes)}", ` +
    `"${littleEndianHex(b, bytes)}", "${littleEndianHex(modulus, bytes)}", ` +
    `"${littleEndianHex(expectedProduct, bytes)}", ${limbs});`);
  montgomeryCount++;
  const exponents: readonly [bigint, number][] = limbs === 16 ?
    [[0n, 1], [1n, 1], [65537n, 3], [(1n << 127n) + 0x12345n, 16]] :
    limbs === 64 ? [[65537n, 3], [(1n << 1023n) + 0x12345n, 128]] :
    limbs === 128 ? [[65537n, 3], [(1n << 2047n) + 0x12345n, 256]] :
    [[65537n, 3]];
  for (const [exponent, exponentBytes] of exponents) {
    const r2 = radix * radix % modulus;
    const expected = modularPow(a, exponent, modulus);
    calls.push(`runModPowCandidate("${littleEndianHex(a, bytes)}", ` +
      `"${bigEndianHex(exponent, exponentBytes)}", "${littleEndianHex(modulus, bytes)}", ` +
      `"${littleEndianHex(r2, bytes)}", "${littleEndianHex(expected, bytes)}", ${limbs});`);
    modPowCount++;
  }
}
const entry = resolve(directory, "entry.ts");
writeFileSync(entry,
  'import { runMontgomeryCandidate, runModPowCandidate } from ' +
  '"../../../fixtures/checks/native-https/rsa_modpow_raw_candidate";\n' + calls.join("\n") + "\n");

for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
  const executable = resolve(directory, `candidate-${arch}`);
  buildNativeNetwork(entry, executable, arch);
  const assembly = readFileSync(executable + ".s", "utf8");
  for (const name of ["montgomeryCore", "montgomeryRaw", "modPowRaw"]) {
    const hot = body(assembly, name);
    assert.doesNotMatch(hot, /\b(?:bl|callq?) _ntsc_[a-z0-9_]+\b/,
      `RSA_RAW_CANDIDATE_RUNTIME_${arch}_${name}`);
    assert.doesNotMatch(hot, arch === "arm64" ? /\b(?:lsl|asr) x\d+, x\d+, #3\b/ :
      /\b(?:shlq|sarq) \$3\b/, `RSA_RAW_CANDIDATE_TAG_${arch}_${name}`);
  }
  const stdout = runNativeNetwork(executable, "RSA_MODPOW_CANDIDATE_PASS", arch, 180000);
  assert.equal((stdout.match(/RSA_MONTGOMERY_CANDIDATE_PASS/g) ?? []).length, montgomeryCount);
  assert.equal((stdout.match(/RSA_MODPOW_CANDIDATE_PASS/g) ?? []).length, modPowCount);
  writeFileSync(executable + ".log", stdout);
  console.log(`RSA_RAW_CANDIDATE_PASS ${arch} montgomery=${montgomeryCount} modPow=${modPowCount}`);
}
