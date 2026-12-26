/** Structural native-assembly canary; numeric representation guards still need manual review. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { nativeFunctionSymbol } from "../network/native-network-build";

function functionBody(assembly: string, name: string): string {
  const start = assembly.indexOf("  " + nativeFunctionSymbol(assembly, name) + ":\n");
  if (start < 0) throw new Error("RSA_SIGN_CT_ASM_FUNCTION_" + name);
  const next = assembly.indexOf("\n  .globl ", start + 1);
  return assembly.slice(start, next < 0 ? assembly.length : next);
}

const bits = Number(process.argv[2] ?? "2048");
assert.ok(bits === 2048 || bits === 4096);
for (const arch of ["arm64", "x86_64"]) {
  const assembly = readFileSync(resolve("out/network-modules/rsa-sign-ct-" + bits + "/rsa-sign-ct-" + arch + ".s"), "utf8");
  const branchless = ["compareRaw", "nonzeroRaw", "verifySignatureRaw", "subtractRaw", "selectRaw",
    "addMaskedRaw", "doubleAddBitMod", "montgomeryCore"];
  for (const name of branchless) {
    const body = functionBody(assembly, name);
    // Every `if` ends at `.L_if_end_N`, whether it tests a flag or (raw lane) branches on the compare.
    assert.equal(/\.L_if_end_/.test(body), false,
      name + " contains a value-selected branch on " + arch);
  }
  const verification = functionBody(assembly, "verifySignatureRaw");
  const verificationBranches = verification.match(/^\s*(?:cbnz|cbz|tbz|tbnz|b\.[a-z]+|j(?!mp)[a-z]+)\s+[^\n]+$/gm) ?? [];
  assert.equal(verificationBranches.length, 2,
    "post-CRT verification must branch only on its two public limb counts on " + arch);
  for (const branch of verificationBranches) {
    // A loop condition enters the body, or (raw lane, fused compare) leaves the loop.
    assert.match(branch, /\.L_for_(?:body_\d+_enter|end_\d+)$/,
      "post-CRT verification branches on a non-loop value on " + arch);
  }
  const exponentiation = functionBody(assembly, "modPowRaw");
  const reduction = functionBody(assembly, "montgomeryCore");
  const entry = functionBody(assembly, "montgomeryRaw");
  const multiply = (arch === "arm64" ? "bl " : "call ") + nativeFunctionSymbol(assembly, "montgomeryCore");
  // Window of 4 bits: table base^0 and base^1, the table loop, the squaring, the
  // windowed product and the final conversion.
  assert.equal(exponentiation.split(multiply).length - 1, 6, "windowed square/multiply sites changed on " + arch);
  assert.equal(entry.split(multiply).length - 1, 1, "standalone Montgomery entry changed on " + arch);
  assert.equal((exponentiation.match(/\.L_if_end_\d+:/g) ?? []).length, 0,
    "modPowRaw must select the table entry by mask, not by branch, on " + arch);
  const exponentiationBranches = exponentiation.match(/^\s*(?:cbnz|cbz|tbz|tbnz|b\.[a-z]+|j(?!mp)[a-z]+)\s+[^\n]+$/gm) ?? [];
  for (const branch of exponentiationBranches) {
    assert.match(branch, /\.L_for_(?:body_\d+_enter|end_\d+)$/,
      "modPowRaw branches on something other than a public loop counter on " + arch);
  }
  assert.equal(/\.L_if_end_/.test(reduction), false,
    "Montgomery reduction must not branch on secret limbs on " + arch);
  const rawFunctions = [...branchless, "equalRaw", "addRaw", "multiplyLongRaw",
    "reduceBytesRaw", "reduceLimbsRaw", "radixSquaredRaw", "exponentMinusTwoRaw",
    "limbsToBytesRaw", "modPowRaw", "montgomeryRaw"];
  for (const name of rawFunctions) {
    const body = functionBody(assembly, name);
    assert.doesNotMatch(body, /\b(?:bl|callq?) _ntsc_[a-z0-9_]+\b/,
      name + " calls runtime on " + arch);
    // Tagging is `<< 3` then `+ 1` on the same register, untagging `>> 3` (arithmetic).
    // A plain `x * 8` of raw code is a lone `lsl #3` and is fine.
    assert.doesNotMatch(body, arch === "arm64" ? /\blsl (x\d+), x\d+, #3\n\s*add \1, \1, #1\b|\basr x\d+, x\d+, #3\b/ :
      /\bshlq \$3, (%\w+)\n\s*addq \$1, \1\b|\bsarq \$3\b/, name + " tags a raw value on " + arch);
  }
  console.log("RSA_SIGN_CT_ASM_STRUCTURE_PASS " + bits + " " + arch);
}
