/** RFC 7748 vectors executed by compiled native binaries on both Darwin ABIs. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch, nativeFunctionSymbol } from "../network/native-network-build";

const output = resolve("out/native-x25519");
mkdirSync(output, { recursive: true });
const source = readFileSync(resolve("packages/ts-native-compiler/src/features/tls/runtime/core/tls13/x25519.ts"), "utf8");
assert.doesNotMatch(source, /\bnumber\s*\[\s*\]/, "X25519_GC_LIMBS");
assert.match(source, /zeroBytes\(X25519_ARENA_BYTES, "erase"\)/, "X25519_ERASABLE_ARENA");
const raw = readFileSync(resolve("packages/ts-native-compiler/src/features/tls/runtime/core/tls13/x25519-raw.ts"), "utf8");
assert.match(raw, /^"use raw";$/m, "X25519_RAW_LANE");

function body(assembly: string, symbol: string): string {
  const label = nativeFunctionSymbol(assembly, symbol);
  const start = assembly.indexOf(`  .globl ${label}\n  ${label}:`);
  assert.ok(start >= 0, `X25519_ASM_SYMBOL_${symbol}`);
  const end = assembly.indexOf("\n  .globl ", start + 10);
  return assembly.slice(start, end < 0 ? assembly.length : end);
}

const architectures: NativeNetworkArch[] = ["arm64", "x86_64"];
for (const arch of architectures) {
  const executable = resolve(output, "vectors-" + arch);
  buildNativeNetwork("fixtures/checks/native-https/x25519_vectors.ts", executable, arch);
  const assembly = readFileSync(executable + ".s", "utf8");
  const arithmetic = ["foldCarry", "fieldMultiply", "fieldSquare", "fieldAdd", "fieldSubtract",
    "fieldMultiplyA24", "fieldCopy", "fieldSet", "fieldSwap", "fieldSquareTimes", "fieldInvert", "fieldEncode",
    "x25519LadderRaw"].map((symbol) => body(assembly, symbol)).join("\n");
  assert.doesNotMatch(arithmetic, /\b(?:bl|callq?) _ntsc_number_[a-z_]+_runtime\b/,
    `X25519_ASM_NUMBER_RUNTIME_${arch}`);
  assert.doesNotMatch(arithmetic, /\b(?:bl|callq?) _ntsc_alloc_(?:heap|raw)\b/,
    `X25519_ASM_GC_ALLOC_${arch}`);
  // The field code has no `if`: every selection is a mask (fixed-count loops only).
  assert.doesNotMatch(arithmetic, /\.L_if_end_/, `X25519_ASM_VALUE_BRANCH_${arch}`);
  const result = runNativeNetwork(executable, "TLS13_X25519_VECTORS_PASS", arch);
  writeFileSync(executable + ".log", result);
  console.log(arch, result.trim());
}
