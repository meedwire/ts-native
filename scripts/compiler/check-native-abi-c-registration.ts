/** Strict TypeScript and native C ABI registration contract on both Darwin ABIs. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compileToAssembly } from "../../packages/ts-native-compiler/src/index";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch } from "../network/native-network-build";

const output = resolve("out/network-modules/abi-c-registration");
mkdirSync(output, { recursive: true });
const typecheck = spawnSync("bunx", ["tsc", "--ignoreConfig", "--strict", "--noEmit", "--skipLibCheck",
  "--moduleResolution", "bundler", "--module", "esnext", "--target", "es2022",
  "fixtures/checks/native-abi/abi_c_registration_kernel.ts",
  "fixtures/checks/native-abi/abi_c_registration_entry.ts",
  "packages/ts-native-types/index.d.ts"], { encoding: "utf8", timeout: 30000 });
assert.equal(typecheck.status, 0, typecheck.stderr + typecheck.stdout);
const invalidTypecheck = spawnSync("bunx", ["tsc", "--ignoreConfig", "--strict", "--noEmit", "--skipLibCheck",
  "--moduleResolution", "bundler", "--module", "esnext", "--target", "es2022",
  "fixtures/checks/native-abi/abi_c_registration_type_invalid.ts",
  "packages/ts-native-types/index.d.ts"], { encoding: "utf8", timeout: 30000 });
assert.notEqual(invalidTypecheck.status, 0, "ABI_C_REGISTRATION_REJECT_OBJECT_PAYLOAD");
assert.match(invalidTypecheck.stderr + invalidTypecheck.stdout, /Argument of type .* is not assignable|Type .* is not assignable/);

const direct = compileToAssembly({ entry: resolve("fixtures/checks/native-abi/abi_c_registration_direct_call.ts"),
  arch: "arm64", platform: "darwin", format: "macho" });
assert.equal(direct.success, false, "ABI_C_REGISTRATION_DIRECT_TS_CALL");
assert.match(direct.diagnostics.map(diagnostic => diagnostic.formatted).join("\n"), /abi\.c.*foreign\.indirect/);

for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
  const executable = resolve(output, `abi-c-registration-${arch}`);
  buildNativeNetwork("fixtures/checks/native-abi/abi_c_registration_entry.ts", executable, arch);
  const assembly = readFileSync(executable + ".s", "utf8");
  for (const name of ["registeredAdd", "registeredAddress", "registeredSignBit", "registeredWrite3"]) {
    const symbol = `  .globl _${name}\n  _${name}:`;
    const begin = assembly.indexOf(symbol);
    assert.ok(begin >= 0, `ABI_C_REGISTRATION_SYMBOL_${name}_${arch}`);
    const end = assembly.indexOf("\n  .globl ", begin + symbol.length);
    const body = assembly.slice(begin, end < 0 ? assembly.length : end);
    assert.doesNotMatch(body, /\b(?:bl|callq?) _ntsc_number_[a-z_]+_runtime\b/, `ABI_C_REGISTRATION_NUMBER_RUNTIME_${name}_${arch}`);
    assert.doesNotMatch(body, /\b(?:lsl|shlq?)\b[^\n]*\b(?:#3|\$3)\b/, `ABI_C_REGISTRATION_VALUE_TAGGING_${name}_${arch}`);
  }
  const expectedBits = `${(-2147483648 >> 31) & 1},${(1073741824 >> 31) & 1}`;
  const stdout = runNativeNetwork(executable, `ABI_C_REGISTRATION_PASS small=20 large=700000011 pointer=1 bits=${expectedBits} write=0,1003,2226`, arch);
  console.log(`${arch} ${stdout.trim()}`);
}
