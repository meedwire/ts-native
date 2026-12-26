/** Execute typed raw compound arithmetic and verify its machine-only lane. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch, nativeFunctionSymbol } from "../network/native-network-build";

const entry = resolve("fixtures/checks/native-abi/abi_raw_compound_arithmetic_entry.ts");
const directory = resolve("out/network-modules/abi-raw-compound-arithmetic");
mkdirSync(directory, { recursive: true });

for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
  const executable = resolve(directory, `abi-raw-compound-${arch}`);
  buildNativeNetwork(entry, executable, arch);
  const stdout = runNativeNetwork(executable, "ABI_RAW_COMPOUND_ARITHMETIC_PASS", arch);
  writeFileSync(executable + ".log", stdout);
  const assembly = readFileSync(executable + ".s", "utf8");
  const start = assembly.indexOf("  " + nativeFunctionSymbol(assembly, "compoundArithmeticRaw") + ":\n");
  assert.ok(start >= 0, `ABI_RAW_COMPOUND_SYMBOL_${arch}`);
  const end = assembly.indexOf("\n  .globl ", start + 1);
  const body = assembly.slice(start, end < 0 ? assembly.length : end);
  assert.doesNotMatch(body, /\b(?:bl|callq?) _ntsc_number_[a-z0-9_]+\b/,
    `ABI_RAW_COMPOUND_RUNTIME_${arch}`);
  assert.match(body, arch === "arm64" ? /\badd x\d+, x\d+, (?:x|#)\d+\b/ : /\baddq %\w+, %\w+\b/);
  assert.match(body, arch === "arm64" ? /\bsub x\d+, x\d+, (?:x|#)\d+\b/ : /\bsubq %\w+, %\w+\b/);
  // `bits *= 2` is strength-reduced to a shift by one.
  assert.match(body, arch === "arm64" ? /\b(?:mul x\d+, x\d+, x\d+|lsl x\d+, x\d+, #1)\b/ :
    /\b(?:imulq %\w+, %\w+|shlq \$1, %\w+)\b/);
  assert.match(body, arch === "arm64" ? /\b(?:sdiv x\d+, x\d+, x|asr x\d+, x\d+, #)\d+\b/ : /\bidivq\b/);
  console.log(`ABI_RAW_COMPOUND_ARITHMETIC_PASS ${arch}`);
}
