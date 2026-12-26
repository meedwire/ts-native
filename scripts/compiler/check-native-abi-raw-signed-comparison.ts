/** Native regression gate for signed raw i32 loops and unsigned pointer words. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { compileToAssembly } from "../../packages/ts-native-compiler/src/index.ts";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch } from "../network/native-network-build";

const entry = resolve("fixtures/checks/native-abi/abi_raw_signed_comparison_entry.ts");
const directory = resolve("out/network-modules/abi-raw-signed-comparison");
mkdirSync(directory, { recursive: true });

function functionBody(assembly: string, symbol: string, prefix: string): string {
  const start = assembly.indexOf(`  ${prefix}${symbol}:\n`);
  assert.ok(start >= 0, `ABI_RAW_SIGNED_SYMBOL_${symbol}`);
  const next = assembly.indexOf("\n  .globl ", start + 1);
  return assembly.slice(start, next < 0 ? assembly.length : next);
}

// These are the JavaScript/TypeScript and unsigned-address oracle values.
assert.equal(-1 < 0, true);
assert.equal(0xf0000000 > 0x10000000, true);

for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
  const executable = resolve(directory, `abi-raw-signed-${arch}`);
  buildNativeNetwork(entry, executable, arch);
  const stdout = runNativeNetwork(executable, "ABI_RAW_SIGNED_COMPARISON_PASS", arch);
  writeFileSync(executable + ".log", stdout);
  const assembly = readFileSync(executable + ".s", "utf8");
  for (const symbol of ["descendingInferred", "descendingAnnotated", "signedLess", "signedIsizeLess",
    "pointerLess", "legacyLess", "mixedLess", "pointerHighOrder"]) {
    const body = functionBody(assembly, symbol, "_");
    assert.doesNotMatch(body, /\b(?:bl|callq?) _ntsc_number_[a-z0-9_]+\b/,
      `ABI_RAW_SIGNED_RUNTIME_${arch}_${symbol}`);
  }
  console.log(`ABI_RAW_SIGNED_COMPARISON_PASS ${arch}`);
}

const armv7 = compileToAssembly({ entry, arch: "armv7", platform: "linux", format: "elf" });
if (!armv7.success) throw new Error(armv7.diagnostics.map((d) => d.formatted).join("\n"));
writeFileSync(resolve(directory, "abi-raw-signed-armv7.s"), armv7.assembly);
for (const symbol of ["descendingInferred", "descendingAnnotated"]) {
  // `i >= 0` as a signed flag (`movge`), or as the fused loop exit on its signed
  // inverse (`blt`); never the unsigned `movhs`/`blo`.
  assert.match(functionBody(armv7.assembly, symbol, ""), /\b(?:movge|blt)\b/,
    `ABI_RAW_SIGNED_ARMV7_${symbol}`);
  assert.doesNotMatch(functionBody(armv7.assembly, symbol, ""), /\b(?:movhs|blo)\b/,
    `ABI_RAW_SIGNED_ARMV7_UNSIGNED_${symbol}`);
}
assert.match(functionBody(armv7.assembly, "signedLess", ""), /\bmovlt\b/);
assert.match(functionBody(armv7.assembly, "signedIsizeLess", ""), /\bmovlt\b/);
for (const symbol of ["pointerLess", "legacyLess", "mixedLess"]) {
  assert.match(functionBody(armv7.assembly, symbol, ""), /\bmovlo\b/,
    `ABI_RAW_UNSIGNED_ARMV7_${symbol}`);
}
assert.match(functionBody(armv7.assembly, "pointerHighOrder", ""), /\bmovhi\b/);
console.log("ABI_RAW_SIGNED_COMPARISON_PASS armv7-asm");
