/** Differential and assembly gate for private RSA DER integer-width inspection. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch, nativeFunctionSymbol } from "../network/native-network-build";

const output = resolve("out/network-modules/rsa-private-bitlength");
mkdirSync(output, { recursive: true });
let expected = "";
for (let first = 0; first < 256; first++) expected += String(32 - Math.clz32(first));
const entry = resolve(output, "entry.ts");
writeFileSync(entry,
  'import { runRsaPrivateBitLength } from "../../../fixtures/checks/native-https/rsa_private_bitlength";\n' +
  `runRsaPrivateBitLength(${JSON.stringify(expected)});\n`);

for (const arch of ["arm64", "x86_64"] as NativeNetworkArch[]) {
  const executable = resolve(output, "bitlength-" + arch);
  buildNativeNetwork(entry, executable, arch);
  const stdout = runNativeNetwork(executable, "RSA_PRIVATE_BIT_LENGTH_NATIVE_PASS", arch);
  const assembly = readFileSync(executable + ".s", "utf8");
  const begin = assembly.indexOf("  " + nativeFunctionSymbol(assembly, "integerBitLengthRaw") + ":\n");
  assert.ok(begin >= 0, "missing raw helper on " + arch);
  const next = assembly.indexOf("\n  .globl ", begin + 1);
  const body = assembly.slice(begin, next < 0 ? assembly.length : next);
  assert.doesNotMatch(body, /\b(?:bl|callq?) _ntsc_[a-z0-9_]+\b/,
    "numeric runtime in private bit-length helper on " + arch);
  assert.doesNotMatch(body, /\.L_if_then_/, "value-selected branch in private bit-length helper on " + arch);
  const conditional = body.match(/^\s*(?:cbnz|cbz|tbz|tbnz|b\.[a-z]+|j(?!mp)[a-z]+)\s+[^\n]+$/gm) ?? [];
  assert.equal(conditional.length, 1, "unexpected conditional branch in helper on " + arch);
  // The loop condition enters the body, or (raw lane, fused compare) leaves the loop.
  assert.match(conditional[0], /\.L_for_(?:body_\d+_enter|end_\d+)$/,
    "helper branch must depend only on fixed loop index on " + arch);
  writeFileSync(executable + ".log", stdout);
  console.log("RSA_PRIVATE_BIT_LENGTH_PASS " + arch);
}
