/**
 * Differential AES/GCM oracle for both engines (CPU kernels and the raw software
 * engine forced by NTSC_CRYPTO_SOFTWARE), and the shape of the software S-box.
 */
import { spawnSync } from "node:child_process";
import { createCipheriv } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildNativeNetwork, runNativeNetwork, type NativeNetworkArch } from "../network/native-network-build";

function pattern(length: number, sample: number, multiplier: number, offset: number): Buffer {
  return Buffer.from(Array.from({ length }, (_, index) => (sample * 73 + index * multiplier + offset) & 255));
}

function expectedAes(sample: number): string {
  const cipher = createCipheriv("aes-128-ecb", pattern(16, sample, 19, 7), null);
  cipher.setAutoPadding(false);
  return Buffer.concat([cipher.update(pattern(16, sample, 31, 11)), cipher.final()]).toString("hex");
}

function expectedGcm(sample: number): string {
  const cipher = createCipheriv("aes-128-gcm", pattern(16, sample, 19, 7), pattern(12, sample, 17, 5));
  cipher.setAAD(pattern(sample % 9, sample, 13, 3));
  return Buffer.concat([
    cipher.update(pattern(sample % 65, sample, 29, 23)),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("hex");
}

/** The software S-box is one straight-line Boyar–Peralta circuit: no call, no branch, no indexed load. */
function checkSboxAssembly(assemblyPath: string, arch: NativeNetworkArch): void {
  const assembly = readFileSync(assemblyPath, "utf8");
  const start = assembly.indexOf("  __ntsc_fn_aesSboxPlanesRaw:");
  const end = assembly.indexOf("\n  .globl ", start + 1);
  if (start < 0 || end < 0) throw new Error("AES_SBOX_ASM_SYMBOL " + arch);
  const core = assembly.slice(start, end);
  if (/^\s*(?:bl|call)\s/m.test(core)) throw new Error("AES_SBOX_ASM_CALL " + arch);
  if (/^\s*(?:cbnz|cbz|tbz|tbnz|b\.[a-z]+|j(?!mp)[a-z]+)\s/m.test(core)) throw new Error("AES_SBOX_ASM_BRANCH " + arch);
  // Only the eight plane loads, at fixed offsets from the planes pointer.
  const loads = core.match(arch === "arm64" ? /\bldr w\d+, \[x\d+(?:, #\d+)?\]/g : /\bmovl \d*\(%\w+\), %\w+/g) ?? [];
  if (loads.length !== 8) throw new Error("AES_SBOX_ASM_LOADS " + arch + " " + loads.length);
}

for (const arch of ["arm64", "x86_64"] satisfies NativeNetworkArch[]) {
  const executable = resolve("out/network-modules/aes-sbox-boolean-" + arch);
  buildNativeNetwork("fixtures/checks/native-https/aes_sbox_boolean.ts", executable, arch);
  checkSboxAssembly(executable + ".s", arch);
  for (const software of [false, true]) {
  // Both engines: the CPU kernels and, forced, the raw software engine with the circuit.
  const env = { ...process.env };
  if (software) env.NTSC_CRYPTO_SOFTWARE = "1"; else delete env.NTSC_CRYPTO_SOFTWARE;
  const run = spawnSync("arch", ["-" + arch, executable], { encoding: "utf8", env, timeout: 60000, maxBuffer: 1048576 });
  if (run.status !== 0 || run.stderr.length > 0) throw new Error("AES_SBOX_RUN " + arch + " " + run.stdout + run.stderr);
  const output = run.stdout;
  const lines = output.trim().split("\n");
  if (lines.length !== 65 || lines[64] !== "AES_SBOX_BOOLEAN_PASS") {
    throw new Error("AES_SBOX_OUTPUT_SHAPE " + arch + ": " + output);
  }
  for (let sample = 0; sample < 32; sample++) {
    if (lines[sample * 2] !== "AES_DIFF " + sample + " " + expectedAes(sample)) {
      throw new Error("AES_SBOX_ECB_DIFFERENTIAL " + arch + " sample=" + sample);
    }
    if (lines[sample * 2 + 1] !== "GCM_DIFF " + sample + " " + expectedGcm(sample)) {
      throw new Error("AES_SBOX_GCM_DIFFERENTIAL " + arch + " sample=" + sample);
    }
  }
  }
  const pointerCase = resolve("out/network-modules/aes-sbox-ptr-case-" + arch);
  buildNativeNetwork("fixtures/checks/native-https/aes_sbox_ptr_case.ts", pointerCase, arch);
  runNativeNetwork(pointerCase, "AES_SBOX_PTR_CASE_PASS", arch);
  console.log("AES_SBOX_BOOLEAN_NODE_PASS " + arch);
}
