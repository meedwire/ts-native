// The expression corpus on real GPUs, against Chrome's WebGPU (Tint) as the oracle.
// macOS: WGSL -> MSL -> Metal. Android (adb device): WGSL -> SPIR-V -> Vulkan. Each platform
// part is skipped where it cannot run. Results are f32 bit patterns of one vec4f per case.
import { beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { adb, androidDevice, buildAndroidExecutable } from "../../../scripts/android/native-android-device";
import { EXPR_CASES } from "./wgsl/expr-corpus.ts";

const root = resolve(import.meta.dir, "../../..");
const darwin = process.platform === "darwin";
const workDir = join(tmpdir(), "ntwg-msl-test");
const chrome: { results: { [name: string]: string[] } } = JSON.parse(readFileSync(resolve(import.meta.dir, "../fixtures/wgsl/expr-chrome.json"), "utf8"));

let device: string | null = null;
try {
  device = androidDevice();
} catch {
  device = null;
}

function newest(dir: string): number {
  let m = 0;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) m = Math.max(m, newest(p));
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) m = Math.max(m, st.mtimeMs);
  }
  return m;
}

beforeAll(() => {
  if (darwin) mkdirSync(workDir, { recursive: true });
}, 600000);

function parse(output: string): { [name: string]: string[] | string } {
  const out: { [name: string]: string[] | string } = {};
  for (const raw of output.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("CASE ")) {
      const parts = line.split(" ");
      out[parts[1]!] = parts.slice(2);
    } else if (line.startsWith("CASE_ERROR ")) {
      out[line.split(" ")[1]!] = line;
    }
  }
  return out;
}

function runMetal(): { [name: string]: string[] | string } {
  const tool = resolve(import.meta.dir, "../tools/expr-run.ts");
  const exe = join(workDir, "expr-run");
  if (!existsSync(exe) || Bun.file(exe).lastModified < newest(resolve(import.meta.dir, ".."))) {
    const r = Bun.spawnSync(["bun", "run", "cli.ts", "compile", tool, "-o", exe, "--platform=darwin", "--format=macho"], { cwd: root });
    if (r.exitCode !== 0) throw new Error("could not build expr-run: " + r.stderr.toString() + r.stdout.toString());
  }
  const r = Bun.spawnSync([exe]);
  expect(r.exitCode, r.stderr.toString()).toBe(0);
  const text = r.stdout.toString();
  expect(text).toContain("EXPR_DONE " + EXPR_CASES.length);
  return parse(text);
}

function runVulkan(): { [name: string]: string[] | string } {
  const exe = buildAndroidExecutable(resolve(import.meta.dir, "../tools/expr-run.ts"), join(tmpdir(), "ntwg-android", "expr-run"), "arm64");
  const remote = "/data/local/tmp/ntwg-expr-run";
  expect(adb(device!, ["push", exe, remote]).status).toBe(0);
  adb(device!, ["shell", "chmod", "755", remote]);
  const r = adb(device!, ["shell", remote + "; echo EXIT=$?"], 300000);
  expect(r.stdout).toContain("EXIT=0");
  expect(r.stdout).toContain("EXPR_DONE " + EXPR_CASES.length);
  return parse(r.stdout.replace(/\r/g, ""));
}

function f32(hex: string): number {
  const view = new DataView(new ArrayBuffer(4));
  view.setUint32(0, parseInt(hex, 16));
  return view.getFloat32(0);
}

// Same bits, or both NaN, or within a relative 1e-5 (transcendentals differ in the last digits between compilers).
function same(a: string, b: string): boolean {
  if (a === b) return true;
  const x = f32(a);
  const y = f32(b);
  if (Number.isNaN(x) && Number.isNaN(y)) return true;
  return Math.abs(x - y) <= 1e-5 * Math.max(Math.abs(x), Math.abs(y)) + 1e-6;
}

function compare(label: string, got: { [name: string]: string[] | string }): void {
  const problems: string[] = [];
  for (const c of EXPR_CASES) {
    const expected = chrome.results[c.name];
    const actual = got[c.name];
    if (expected === undefined) {
      problems.push(c.name + ": no Chrome reference");
      continue;
    }
    if (actual === undefined || typeof actual === "string") {
      problems.push(c.name + ": " + (actual === undefined ? "missing" : actual));
      continue;
    }
    for (let k = 0; k < 4; k++) if (!same(actual[k]!, expected[k]!)) problems.push(c.name + "[" + k + "]: " + label + " " + actual[k] + " (" + f32(actual[k]!) + ") vs Chrome " + expected[k] + " (" + f32(expected[k]!) + ")");
  }
  expect(problems).toEqual([]);
}

test("the Chrome reference covers the whole corpus", () => {
  for (const c of EXPR_CASES) expect(chrome.results[c.name], c.name).toBeDefined();
});

test("expression corpus on Metal equals Chrome", () => {
  if (!darwin) return;
  compare("metal", runMetal());
}, 900000);

test("expression corpus on Vulkan (SPIR-V) equals Chrome", () => {
  if (device === null) return;
  compare("vulkan", runVulkan());
}, 900000);
