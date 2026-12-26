/**
 * Software GHASH (crypto-raw.ts) on both Darwin ABIs: its multiply branches
 * only on public loop counters and calls nothing, and AES-GCM matches Node on
 * both engines (CPU kernels, and the raw engine forced by NTSC_CRYPTO_SOFTWARE).
 */
import { spawnSync } from "node:child_process";
import { createCipheriv } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { buildNativeNetwork, type NativeNetworkArch } from "../network/native-network-build";

const entry = "fixtures/checks/native-https/aes_sbox_boolean.ts";
const source = ts.createSourceFile("crypto-raw.ts", readFileSync("packages/ts-native-compiler/src/features/tls/runtime/core/tls/crypto-raw.ts", "utf8"),
  ts.ScriptTarget.Latest, true);
const core = source.statements.find((statement): statement is ts.FunctionDeclaration =>
  ts.isFunctionDeclaration(statement) && statement.name?.text === "ghashMultiplyRaw");
if (!core?.body) throw new Error("GHASH_CORE_SOURCE_MISSING");
let loops = 0;
function inspect(node: ts.Node): void {
  if (ts.isForStatement(node)) loops++;
  else if (ts.isIfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node) || ts.isConditionalExpression(node) ||
    ts.isSwitchStatement(node) || (ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || node.operatorToken.kind === ts.SyntaxKind.BarBarToken))) {
    throw new Error("GHASH_UNREVIEWED_CONTROL_FLOW");
  }
  ts.forEachChild(node, inspect);
}
inspect(core.body);
if (loops !== 2) throw new Error("GHASH_CONTROL_FLOW_SHAPE");

function functionBody(assembly: string, name: string, arch: NativeNetworkArch): string {
  const start = assembly.indexOf("  __ntsc_fn_" + name + ":");
  const end = assembly.indexOf("\n  .globl ", start + 1);
  if (start < 0 || end < 0) throw new Error("GHASH_ASM_SYMBOL " + name + " " + arch);
  return assembly.slice(start, end);
}

function checkAssembly(path: string, arch: NativeNetworkArch): void {
  const assembly = readFileSync(path, "utf8");
  const body = functionBody(assembly, "ghashMultiplyRaw", arch);
  // Only the fixed big-endian word helpers, which are straight-line themselves.
  const calls = [...body.matchAll(/^\s*(?:bl|call) ([A-Za-z0-9_]+)\s*$/gm)].map((match) => match[1]);
  if (calls.some((name) => name !== "__ntsc_fn_loadBigEndian" && name !== "__ntsc_fn_storeBigEndian")) {
    throw new Error("GHASH_ASM_CALL " + arch + " " + calls.join(","));
  }
  for (const helper of ["loadBigEndian", "storeBigEndian"]) {
    const code = functionBody(assembly, helper, arch);
    if (/^\s*(?:bl|call|cbnz|cbz|tbz|tbnz|b\.[a-z]+|j(?!mp)[a-z]+)\s/m.test(code)) throw new Error("GHASH_HELPER_FLOW " + helper + " " + arch);
  }
  if (/\.L_if_end_/.test(body)) throw new Error("GHASH_ASM_VALUE_BRANCH " + arch);
  const branches = body.match(/^\s*(?:cbnz|cbz|tbz|tbnz|b\.[a-z]+|j(?!mp)[a-z]+)\s+[^\n]+$/gm) ?? [];
  // The two fixed loops: with words in registers each one ends in a branch back to its own start.
  const isLoop = (branch: string): boolean => {
    if (/\.L_for_(?:body_\d+_enter|end_\d+)$/.test(branch)) return true;
    const label = /\.L_num_raw\d+_\d+$/.exec(branch)?.[0];
    return label !== undefined && body.indexOf(label + ":") >= 0 && body.indexOf(label + ":") < body.indexOf(branch);
  };
  if (branches.length !== 2 || !branches.every(isLoop)) {
    throw new Error("GHASH_ASM_BRANCH " + arch + " " + branches.join(" | "));
  }
}

function pattern(length: number, sample: number, multiplier: number, offset: number): Buffer {
  return Buffer.from(Array.from({ length }, (_, index) => (sample * 73 + index * multiplier + offset) & 255));
}

function expectedGcm(sample: number): string {
  const cipher = createCipheriv("aes-128-gcm", pattern(16, sample, 19, 7), pattern(12, sample, 17, 5));
  cipher.setAAD(pattern(sample % 9, sample, 13, 3));
  return Buffer.concat([cipher.update(pattern(sample % 65, sample, 29, 23)), cipher.final(), cipher.getAuthTag()])
    .toString("hex");
}

for (const arch of ["arm64", "x86_64"] satisfies NativeNetworkArch[]) {
  const executable = resolve("out/network-modules/ghash-raw-" + arch);
  buildNativeNetwork(entry, executable, arch);
  checkAssembly(executable + ".s", arch);
  for (const software of [false, true]) {
    const env = { ...process.env };
    if (software) env.NTSC_CRYPTO_SOFTWARE = "1"; else delete env.NTSC_CRYPTO_SOFTWARE;
    const run = spawnSync("arch", ["-" + arch, executable], { encoding: "utf8", env, timeout: 60000, maxBuffer: 1048576 });
    if (run.status !== 0 || run.stderr.length > 0) throw new Error("GHASH_RUN " + arch + " " + run.stdout + run.stderr);
    const lines = run.stdout.trim().split("\n");
    if (lines.length !== 65 || lines[64] !== "AES_SBOX_BOOLEAN_PASS") throw new Error("GHASH_OUTPUT_SHAPE " + arch);
    for (let sample = 0; sample < 32; sample++) {
      if (lines[sample * 2 + 1] !== "GCM_DIFF " + sample + " " + expectedGcm(sample)) {
        throw new Error("GHASH_GCM_DIFFERENTIAL " + arch + " software=" + software + " sample=" + sample);
      }
    }
  }
  console.log("GHASH_RAW_NODE_PASS " + arch);
}
