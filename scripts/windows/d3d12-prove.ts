#!/usr/bin/env bun
/**
 * Prova do backend Direct3D 12 do `native-webgpu` num Windows real, fora da tela: compila no Mac
 * (`linkWindowsLibrary`, EXE), copia por scp, roda cada ferramenta por adaptador e confere os pixels.
 *
 *   NTSC_WINDOWS_SSH=win NTSC_WINDOWS_DIR='C:\rnw088\ntsc-ui\win-d3d12' bun run scripts/windows/d3d12-prove.ts [adaptador...]
 *
 * Adaptadores: nomes aceitos por NTWG_D3D12_ADAPTER (padrao: intel nvidia basic). Sem NTSC_WINDOWS_SSH so compila.
 * Escreve apenas em NTSC_WINDOWS_DIR no PC. Rode sob a trava de CPU (`.cache/coord/cpu-lock.sh`).
 * Saida: uma linha por verificacao (`OK`/`DIFF`), resumo no fim; codigo 1 se alguma diferir.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createToolchain } from "../../packages/ts-native-module-kit/src/toolchain.ts";
import { linkWindowsLibrary } from "../../packages/ts-native-module-kit/src/windows.ts";

const root = resolve(import.meta.dir, "../..");
const outputDirectory = "out/win-d3d12";
const tools = ["triangle", "d3d12-features", "expr-run"];

export const FEATURE_EXPECTED: { [name: string]: string } = {
  uniform: "255 128 0 255",
  "scissor-inside": "255 128 0 255",
  "scissor-outside": "0 0 0 255",
  "dynamic-offset-0": "255 0 0 255",
  "dynamic-offset-256": "0 0 255 255",
  "vertex-index-blend": "128 128 128 255",
  "texture-top-left": "255 0 0 255",
  "texture-bottom-right": "255 255 0 255",
  "a8-left": "255 255 255 64",
  "a8-right": "255 255 255 255",
  // one encoder, four bind groups with different samplers (linear results vary by one between GPUs: see FEATURE_TOLERANCE)
  "multi-group-1": "0 0 0 255",
  "multi-group-3": "96 96 96 255",
  "multi-group-4": "159 159 159 255",
  "multi-group-7": "255 255 255 255",
  // 65 envios pequenos antes de um quadro: chegam certos, o ultimo por cima vale, e nenhum manda a GPU trabalhar por conta propria
  "uploads-first": "0 0 7 255",
  "uploads-middle": "150 90 7 255",
  "uploads-over": "9 8 200 255",
  "uploads-rounds": "0",
  "uploads-large-top": "50 0 0 255",
  "uploads-large-bottom": "150 0 0 255",
  "uploads-after-large": "1 2 3 255",
};
const FEATURE_TOLERANCE: { [name: string]: number } = { "multi-group-3": 2, "multi-group-4": 2 };

function sameWithin(got: string | undefined, expected: string, tolerance: number): boolean {
  if (got === undefined) return false;
  const a = got.split(" ").map(Number);
  const b = expected.split(" ").map(Number);
  return a.length === b.length && a.every((value, index) => Math.abs(value - (b[index] as number)) <= tolerance);
}

// Corpus de expressoes: o que o backend D3D12 ainda NAO iguala ao Chrome e por que (os demais casos devem igualar).
// `short-circuit-*`: o writer HLSL recusa `&&`/`||` com chamada a direita (limite declarado); `builtins-trig`: sin/cos de
// argumentos grandes do D3D (mesmos bits na Intel, NVIDIA e WARP, logo nao e hardware).
const EXPR_KNOWN: string[] = ["short-circuit-and", "short-circuit-or", "short-circuit-value", "builtins-trig"];
const chromeExpr: { results: { [name: string]: string[] } } = JSON.parse(readFileSync(resolve(root, "packages/native-webgpu/fixtures/wgsl/expr-chrome.json"), "utf8"));

function f32(hex: string): number {
  const view = new DataView(new ArrayBuffer(4));
  view.setUint32(0, parseInt(hex, 16));
  return view.getFloat32(0);
}

// Mesma regra do expr-corpus.test.ts: mesmos bits, ambos NaN, ou erro relativo de 1e-5.
function sameBits(a: string, b: string): boolean {
  if (a === b) return true;
  const x = f32(a);
  const y = f32(b);
  if (Number.isNaN(x) && Number.isNaN(y)) return true;
  return Math.abs(x - y) <= 1e-5 * Math.max(Math.abs(x), Math.abs(y)) + 1e-6;
}

const kit = createToolchain(root);
mkdirSync(resolve(root, outputDirectory), { recursive: true });
const exes: string[] = [];
for (const tool of tools) {
  exes.push(linkWindowsLibrary(kit, { entry: `packages/native-webgpu/tools/${tool}.ts`, name: tool, shared: false, outputDirectory, optimize: "O2" }));
}
console.log(`built ${exes.join(" ")}`);

const host = process.env.NTSC_WINDOWS_SSH;
const directory = process.env.NTSC_WINDOWS_DIR;
if (!host || !directory) {
  console.log("NTSC_WINDOWS_SSH/NTSC_WINDOWS_DIR ausentes: execucao no Windows PULADA");
  process.exit(0);
}
const copy = spawnSync("scp", ["-q", ...exes, `${host}:${directory.replace(/\\/g, "/")}/`], { encoding: "utf8", env: { ...process.env, COPYFILE_DISABLE: "1" } });
if (copy.status !== 0) { console.error(copy.stderr); process.exit(1); }

function runOnPc(tool: string, adapter: string): string {
  const command = `cd /d ${directory} && set NTWG_D3D12_ADAPTER=${adapter}&& powershell -NoProfile -Command "& .\\${tool}.exe 2>&1 | Out-String -Stream; Write-Output ('exit=' + $LASTEXITCODE)"`;
  const run = spawnSync("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=20", host as string, command], { encoding: "utf8", timeout: 600000 });
  return run.stdout.split("\n").filter((line) => !line.startsWith("**")).join("\n").replace(/\r/g, "");
}

// Referencia do pacote: o mesmo JSON que o teste de Metal/Vulkan compara com `toEqual` (igualdade exata).
const chrome: { probes: number[][] } = JSON.parse(readFileSync(resolve(root, "packages/native-webgpu/fixtures/wgsl/chrome-triangle.json"), "utf8"));
const adapters = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ["intel", "nvidia", "basic"];
let failures = 0;
// Without a name: the one of the desktop, which the system lists first.
const [taken, first] = ["", "0"].map((adapter) => /ADAPTER (.*)/.exec(runOnPc("triangle", adapter))?.[1]);
if (taken === undefined || taken !== first) failures++;
console.log(`${taken !== undefined && taken === first ? "OK  " : "DIFF"} default ${taken}, first of the system ${first}`);
for (const adapter of adapters) {
  const triangle = runOnPc("triangle", adapter);
  const name = /ADAPTER (.*)/.exec(triangle)?.[1] ?? "?";
  const probes = [...triangle.matchAll(/^PX (\d+) (\d+) (\d+) (\d+) (\d+) (\d+)$/gm)].map((m) => m.slice(1).map(Number));
  const same = JSON.stringify(probes) === JSON.stringify(chrome.probes);
  console.log(`${same ? "OK  " : "DIFF"} triangle [${adapter}] ${name} exit=${/exit=(-?\d+)/.exec(triangle)?.[1]}`);
  if (!same) {
    failures++;
    for (let i = 0; i < chrome.probes.length; i++) if (JSON.stringify(probes[i]) !== JSON.stringify(chrome.probes[i])) console.log(`     probe ${i}: got ${probes[i]} expected ${chrome.probes[i]}`);
  }
  const features = runOnPc("d3d12-features", adapter);
  for (const [feature, expected] of Object.entries(FEATURE_EXPECTED)) {
    const got = new RegExp(`^FEATURE ${feature} (.*)$`, "m").exec(features)?.[1];
    const ok = sameWithin(got, expected, FEATURE_TOLERANCE[feature] ?? 0);
    if (!ok) failures++;
    console.log(`${ok ? "OK  " : "DIFF"} feature ${feature} [${adapter}] ${ok ? "" : `got ${got} expected ${expected}`}`);
  }
  const expr = runOnPc("expr-run", adapter);
  const seen: string[] = [];
  let exprBad = 0;
  for (const line of expr.split("\n")) {
    const parts = line.trim().split(" ");
    if (parts[0] !== "CASE" && parts[0] !== "CASE_ERROR") continue;
    const caseName = parts[1] as string;
    seen.push(caseName);
    const wanted = chromeExpr.results[caseName];
    const good = parts[0] === "CASE" && wanted !== undefined && [0, 1, 2, 3].every((k) => sameBits(parts[2 + k] as string, wanted[k] as string));
    if (!good && !EXPR_KNOWN.includes(caseName)) { exprBad++; console.log(`DIFF expr ${caseName} [${adapter}] ${line.slice(0, 120)}`); }
  }
  failures += exprBad;
  console.log(`${exprBad === 0 ? "OK  " : "DIFF"} expr corpus [${adapter}] ${seen.length} casos, ${seen.filter((n) => !EXPR_KNOWN.includes(n)).length - exprBad} iguais ao Chrome fora os ${EXPR_KNOWN.length} conhecidos`);
  for (const line of features.split("\n")) if (line.startsWith("TIME") || line.startsWith("ERROR")) console.log(`     ${adapter}: ${line}`);
}
process.exit(failures === 0 ? 0 : 1);
