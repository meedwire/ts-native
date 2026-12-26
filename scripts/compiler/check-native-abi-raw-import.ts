/** Cross-module raw C ABI canary for native indirect calls. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { compileToAssembly } from "../../packages/ts-native-compiler/src/index";
import { createLoweringContext } from "../../packages/ts-native-compiler/src/pipeline/lowering";
import { lowerStatement } from "../../packages/ts-native-compiler/src/parser/lower";
import { createNativeTsCompilerOptions } from "../../packages/ts-native-compiler/src/pipeline/compiler-options";
import { collectNativeAbiAnnotations } from "../../packages/ts-native-compiler/src/features/ffi/abi-annotation";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch } from "../network/native-network-build";

const output = resolve("out/network-modules/abi-raw-import");
mkdirSync(output, { recursive: true });
const kernelPath = resolve("fixtures/checks/native-abi/abi_raw_import_kernel.ts");
// abi.c registrations are resolved by the TypeChecker, so lower the program's own source.
const kernelProgram = ts.createProgram([kernelPath, resolve("packages/ts-native-types/index.d.ts")], createNativeTsCompilerOptions());
const kernel = kernelProgram.getSourceFile(kernelPath)!;
const annotations = collectNativeAbiAnnotations(kernelProgram, [kernel]);
assert.deepEqual(annotations.errors, [], "ABI_RAW_IMPORT_REGISTRATION_ERRORS");
const context = createLoweringContext(kernel);
context.nativeAbiCFunctionKeys = annotations.cFunctionKeys;
context.nativeAbiRegistrationSites = annotations.registrationSites;
const lowered = kernel.statements.flatMap(statement => lowerStatement(statement, context));
const rawExports = lowered.filter(statement => statement.kind === "function" && statement.name.startsWith("rawImported"));
assert.equal(rawExports.length, 3, "ABI_RAW_IMPORT_LOWERED_EXPORTS");
for (const statement of rawExports) {
  assert.equal(statement.rawLane, true, `ABI_RAW_IMPORT_LOWERING_LANE_${statement.name}`);
  assert.equal(statement.rawAbi, "c", `ABI_RAW_IMPORT_LOWERING_ABI_${statement.name}`);
}
for (const fixture of ["abi_raw_import_direct_call", "abi_raw_import_alias_call"]) {
  const result = compileToAssembly({
    entry: resolve(`fixtures/checks/native-abi/${fixture}.ts`),
    arch: "arm64", platform: "darwin", format: "macho",
  });
  assert.equal(result.success, false, `ABI_RAW_IMPORT_DIRECT_TS_CALL_${fixture}`);
  assert.match(result.diagnostics.map(diagnostic => diagnostic.formatted).join("\n"), /abi\.c.*foreign\.indirect/);
}
const floatResult = compileToAssembly({
  entry: resolve("fixtures/checks/native-abi/abi_raw_import_float_invalid.ts"),
  arch: "arm64", platform: "darwin", format: "macho",
});
assert.equal(floatResult.success, false, "ABI_RAW_IMPORT_FLOAT_REJECTED");
assert.match(floatResult.diagnostics.map(diagnostic => diagnostic.formatted).join("\n"), /lane raw aceita somente palavras escalares/);
for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
  const executable = resolve(output, `abi-raw-import-${arch}`);
  buildNativeNetwork("fixtures/checks/native-abi/abi_raw_import_entry.ts", executable, arch);
  const assembly = readFileSync(executable + ".s", "utf8");
  for (const name of ["rawImportedAdd", "rawImportedAddress", "rawImportedWrite3"]) {
    const symbol = `  .globl _${name}\n  _${name}:`;
    const begin = assembly.indexOf(symbol);
    assert.ok(begin >= 0, `ABI_RAW_IMPORT_SYMBOL_${name}_${arch}`);
    const end = assembly.indexOf("\n  .globl ", begin + symbol.length);
    const body = assembly.slice(begin, end < 0 ? assembly.length : end);
    assert.doesNotMatch(body, /\b(?:bl|callq?) _ntsc_number_[a-z_]+_runtime\b/, `ABI_RAW_IMPORT_NUMBER_RUNTIME_${name}_${arch}`);
    assert.doesNotMatch(body, /\b(?:bl|callq?) _ntsc_alloc_(?:heap|raw)\b/, `ABI_RAW_IMPORT_ALLOCATION_${name}_${arch}`);
    assert.doesNotMatch(body, /\b(?:lsl|shlq?)\b[^\n]*\b(?:#3|\$3)\b/, `ABI_RAW_IMPORT_VALUE_TAGGING_${name}_${arch}`);
  }
  const stdout = runNativeNetwork(executable, "ABI_RAW_IMPORT_PASS small=20 large=700000011 pointer=1 write=0,1003,2226", arch);
  console.log(`${arch} ${stdout.trim()}`);
}
