// The SPIR-V writer against independent oracles that are not our own code:
// spirv-val (Khronos validator, Vulkan 1.0 rules) over every vertex/fragment entry point of
// the corpus, and spirv-cross -> MSL -> the real Metal compiler for the shaders the UI
// uses, so the module is also checked for meaning, not only for well-formedness.
// Skipped when the Khronos tools are not installed.
import { beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { analyzeWgsl, formatDiagnostic } from "./index.ts";
import { writeSpirv } from "./spirv.ts";
import { spvF32Bits } from "./spirv-module.ts";
import { ACCEPT_CORPUS } from "./corpus.ts";
import { DIFF_CORPUS } from "./diff-corpus.ts";
import { EXPR_CASES, EXPR_STATIC, exprSource } from "./expr-corpus.ts";

const root = resolve(import.meta.dir, "../../../..");
const fixture = (name: string) => readFileSync(resolve(import.meta.dir, "../../fixtures/wgsl", name), "utf8");
const darwin = process.platform === "darwin";
const workDir = join(tmpdir(), "ntwg-msl-test");
const checker = join(workDir, "msl-check");
const tools = Bun.which("spirv-val") !== null && Bun.which("spirv-cross") !== null && Bun.which("spirv-dis") !== null;

beforeAll(() => {
  if (!darwin || !tools) return;
  mkdirSync(workDir, { recursive: true });
  const tool = resolve(import.meta.dir, "../../tools/msl-check.ts");
  if (existsSync(checker) && Bun.file(checker).lastModified > Bun.file(tool).lastModified) return;
  const r = Bun.spawnSync(["bun", "run", "cli.ts", "compile", tool, "-o", checker, "--platform=darwin", "--format=macho"], { cwd: root });
  if (r.exitCode !== 0) throw new Error("could not build msl-check: " + r.stderr.toString() + r.stdout.toString());
}, 300000);

let counter = 0;
function save(words: number[]): string {
  mkdirSync(workDir, { recursive: true });
  const path = join(workDir, "spv-" + counter++ + ".spv");
  const buf = Buffer.alloc(words.length * 4);
  words.forEach((x, i) => buf.writeUInt32LE(x >>> 0, i * 4));
  writeFileSync(path, buf);
  return path;
}

function validate(words: number[]): string {
  const path = save(words);
  const r = Bun.spawnSync(["spirv-val", "--target-env", "vulkan1.0", path]);
  return (r.stdout.toString() + r.stderr.toString()).trim();
}

function entries(source: string): { name: string; words: number[]; diagnostics: string[] }[] {
  const a = analyzeWgsl(source);
  if (!a.ok) return [];
  const out: { name: string; words: number[]; diagnostics: string[] }[] = [];
  for (const e of a.checked!.entryPoints) {
    if (e.stage !== "vertex" && e.stage !== "fragment") continue;
    const r = writeSpirv(a.checked!, e.name);
    out.push({ name: e.name, words: r.ok ? r.words : [], diagnostics: r.ok ? [] : r.diagnostics.map((d) => formatDiagnostic(d)) });
  }
  return out;
}

test("f32 bit patterns", () => {
  expect(spvF32Bits(0)).toBe(0);
  expect(spvF32Bits(-0)).toBe(0x80000000);
  expect(spvF32Bits(1)).toBe(0x3f800000);
  expect(spvF32Bits(-2)).toBe(0xc0000000);
  expect(spvF32Bits(0.1)).toBe(0x3dcccccd);
  expect(spvF32Bits(3.4028234663852886e38)).toBe(0x7f7fffff);
  expect(spvF32Bits(1.1754943508222875e-38)).toBe(0x00800000);
  expect(spvF32Bits(1.401298464324817e-45)).toBe(1);
  expect(spvF32Bits(Infinity)).toBe(0x7f800000);
  expect(spvF32Bits(-Infinity)).toBe(0xff800000);
  expect(spvF32Bits(NaN)).toBe(0x7fc00000);
  expect(spvF32Bits(1e-4)).toBe(0x38d1b717);
  // agrees with the platform on a sweep
  const view = new DataView(new ArrayBuffer(4));
  for (const x of [0.5, 0.75, 1.5, 100.25, 12345.678, 1e-10, 1e10, -3.14159, 65504, 7e-39, 1e-44, 0.3333333333]) {
    view.setFloat32(0, x);
    expect(spvF32Bits(x)).toBe(view.getUint32(0));
  }
});

test("UI shaders: SPIR-V validates for Vulkan and means the same thing after spirv-cross -> MSL -> Metal", () => {
  if (!tools) return;
  for (const name of ["ui-box.wgsl", "ui-text.wgsl", "ui-image.wgsl"]) {
    const found = entries(fixture(name));
    expect(found.map((e) => e.name)).toEqual(["vs_main", "fs_main"]);
    for (const e of found) {
      expect(e.diagnostics, name + " " + e.name).toEqual([]);
      expect(validate(e.words), name + " " + e.name).toBe("");
      if (!darwin) continue;
      const path = save(e.words);
      const cross = Bun.spawnSync(["spirv-cross", "--msl", path]);
      expect(cross.exitCode, name + " " + e.name).toBe(0);
      const mslPath = path + ".metal";
      writeFileSync(mslPath, cross.stdout.toString());
      const verdict = Bun.spawnSync([checker, mslPath]).stdout.toString().trim();
      expect(verdict.startsWith("MSL_OK"), name + " " + e.name + "\n" + verdict).toBe(true);
    }
  }
});

test("reflection: stage interface and descriptors", () => {
  const a = analyzeWgsl(fixture("ui-text.wgsl"));
  const fs = writeSpirv(a.checked!, "fs_main");
  expect(fs.entryPoint!.stage).toBe("fragment");
  expect(fs.entryPoint!.resources.map((r) => [r.name, r.kind, r.group, r.binding, r.slot])).toEqual([
    ["u", "uniform-buffer", 0, 0, 0],
    ["atlas", "texture", 0, 1, 1],
    ["atlasSampler", "sampler", 0, 2, 2],
  ]);
  expect(fs.entryPoint!.outputs.map((o) => [o.name, o.location])).toEqual([["result", 0]]);
  expect(writeSpirv(a.checked!, "nope").ok).toBe(false);
});

test("corpus sweep: every vertex/fragment entry point is valid SPIR-V, or is refused with a stated reason", () => {
  if (!tools) return;
  const sources: { name: string; source: string }[] = [...ACCEPT_CORPUS, ...DIFF_CORPUS];
  let valid = 0;
  const refused: Record<string, number> = {};
  const failures: string[] = [];
  for (const c of sources) {
    for (const e of entries(c.source)) {
      if (e.diagnostics.length > 0) {
        for (const d of e.diagnostics) {
          const reason = d.replace(/^\d+:\d+: error: /, "");
          refused[reason] = (refused[reason] ?? 0) + 1;
          if (!/not supported|supports vertex|must be constants|must be module-scope|cannot assign|cannot modify|no body|column stride/.test(reason)) failures.push(c.name + " " + e.name + ": " + d);
        }
        continue;
      }
      const verdict = validate(e.words);
      if (verdict !== "") failures.push(c.name + " " + e.name + ": " + verdict);
      else valid++;
    }
  }
  expect(failures).toEqual([]);
  expect(valid).toBeGreaterThan(20);
  console.log("SPIR-V sweep: " + valid + " valid entry points; refused: " + JSON.stringify(refused));
}, 300000);

function sweep(label: string, programs: { name: string; source: string }[], entryNames: string[] | null): void {
  const failures: string[] = [];
  let valid = 0;
  for (const p of programs) {
    const a = analyzeWgsl(p.source);
    if (!a.ok) {
      failures.push(p.name + ": WGSL rejected: " + a.diagnostics.map((d) => formatDiagnostic(d)).join("; "));
      continue;
    }
    const found = entries(p.source);
    if (found.length === 0) failures.push(p.name + ": no vertex/fragment entry point");
    for (const e of found) {
      if (entryNames !== null && entryNames.indexOf(e.name) < 0) continue;
      if (e.diagnostics.length > 0) {
        failures.push(p.name + " " + e.name + ": " + e.diagnostics.join("; "));
        continue;
      }
      const verdict = validate(e.words);
      if (verdict !== "") failures.push(p.name + " " + e.name + ": " + verdict);
      else valid++;
    }
  }
  expect(failures).toEqual([]);
  console.log(label + ": " + valid + " valid entry points");
}

test("expression corpus: every case compiles to valid SPIR-V (vertex and fragment)", () => {
  if (!tools) return;
  sweep("expr", EXPR_CASES.map((c) => ({ name: c.name, source: exprSource(c) })), null);
}, 300000);

test("static corpus: textures, derivatives, stage IO and uniform shapes compile to valid SPIR-V", () => {
  if (!tools) return;
  sweep("static", EXPR_STATIC, null);
}, 300000);

// ---- the writer compiled by ntsc against the writer under Bun ----------------------------------------------

test("the SPIR-V writer compiled by ntsc emits the same words as under Bun", () => {
  if (!darwin) return;
  const tool = resolve(import.meta.dir, "../../tools/wgsl-to-spirv.ts");
  const exe = join(workDir, "wgsl-to-spirv");
  const r = Bun.spawnSync(["bun", "run", "cli.ts", "compile", tool, "-o", exe, "--platform=darwin", "--format=macho"], { cwd: root });
  expect(r.exitCode, r.stderr.toString() + r.stdout.toString()).toBe(0);
  const programs: { name: string; source: string }[] = [
    ...["ui-box.wgsl", "ui-text.wgsl", "ui-image.wgsl"].map((n) => ({ name: n, source: fixture(n) })),
    ...EXPR_CASES.slice(0, 12).map((c) => ({ name: c.name, source: exprSource(c) })),
    ...EXPR_CASES.filter((c) => /matrix|builtins|short-circuit|switch|loop-nested|struct/.test(c.name)).map((c) => ({ name: c.name, source: exprSource(c) })),
    ...EXPR_STATIC.filter((c) => /textures|stage-io|uniform/.test(c.name)),
  ];
  let compared = 0;
  for (const p of programs) {
    const a = analyzeWgsl(p.source);
    expect(a.ok, p.name).toBe(true);
    for (const e of a.checked!.entryPoints) {
      if (e.stage !== "vertex" && e.stage !== "fragment") continue;
      const expected = writeSpirv(a.checked!, e.name);
      const got = Bun.spawnSync([exe, p.source, e.name]);
      if (!expected.ok) {
        expect(got.stdout.toString(), p.name + " " + e.name).toContain("SPIRV_WRITE_ERROR");
        continue;
      }
      const words = got.stdout.toString().trim().split("\n").map((h) => parseInt(h, 16));
      expect(words.length, p.name + " " + e.name).toBe(expected.words.length);
      expect(words, p.name + " " + e.name).toEqual(expected.words);
      compared++;
    }
  }
  expect(compared).toBeGreaterThan(40);
}, 600000);
