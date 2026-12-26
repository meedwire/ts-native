import { beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { analyzeWgsl, formatDiagnostic } from "./index.ts";
import { writeMsl } from "./msl.ts";
import {
  SRC_ARRAYS,
  SRC_BUILTINS,
  SRC_CONTROL,
  SRC_FLOATS,
  SRC_FMOD,
  SRC_HELPERS,
  SRC_INTEGER,
  SRC_INTERP,
  SRC_LAYOUT,
  SRC_MRT,
  SRC_PAIR,
  SRC_RESERVED,
  SRC_TEXTURES,
} from "./corpus.ts";

const root = resolve(import.meta.dir, "../../../..");
const fixture = (name: string) => readFileSync(resolve(import.meta.dir, "../../fixtures/wgsl", name), "utf8");

// The Metal compiler is reached through a tool written in TS and built by ntsc.
// It only exists on macOS; elsewhere the Metal checks are skipped.
const darwin = process.platform === "darwin";
const workDir = join(tmpdir(), "ntwg-msl-test");
const checker = join(workDir, "msl-check");

beforeAll(() => {
  if (!darwin) return;
  mkdirSync(workDir, { recursive: true });
  const tool = resolve(import.meta.dir, "../../tools/msl-check.ts");
  if (existsSync(checker) && Bun.file(checker).lastModified > Bun.file(tool).lastModified) return;
  const r = Bun.spawnSync(["bun", "run", "cli.ts", "compile", tool, "-o", checker, "--platform=darwin", "--format=macho"], { cwd: root });
  if (r.exitCode !== 0) throw new Error("could not build msl-check: " + r.stderr.toString() + r.stdout.toString());
}, 300000);

function toMsl(source: string): string {
  const a = analyzeWgsl(source);
  expect(a.diagnostics.map((d) => formatDiagnostic(d))).toEqual([]);
  const r = writeMsl(a.checked!);
  expect(r.diagnostics.map((d) => formatDiagnostic(d))).toEqual([]);
  expect(r.ok).toBe(true);
  return r.code;
}

let counter = 0;
function metalAccepts(msl: string): void {
  if (!darwin) return;
  const path = join(workDir, "case-" + counter++ + ".metal");
  writeFileSync(path, msl);
  const r = Bun.spawnSync([checker, path]);
  const out = r.stdout.toString().trim();
  if (!out.startsWith("MSL_OK") || out.indexOf("MSL_WARN") >= 0) throw new Error(out + "\n----\n" + msl);
}

test("the Metal oracle itself rejects invalid MSL, warnings and broken layout asserts", () => {
  if (!darwin) return;
  expect(() => metalAccepts("#include <metal_stdlib>\nusing namespace metal;\nfragment float4 f() { return float3(1.0); }\n")).toThrow();
  expect(() => metalAccepts("#include <metal_stdlib>\nusing namespace metal;\nstruct A { float4 a; float b; };\nstatic_assert(sizeof(A) == 16, \"x\");\n")).toThrow();
});

function compiles(source: string): string {
  const msl = toMsl(source);
  metalAccepts(msl);
  return msl;
}

test("UI shaders: WGSL -> MSL -> Metal", () => {
  for (const name of ["ui-box.wgsl", "ui-text.wgsl", "ui-image.wgsl"]) compiles(fixture(name));
});

test("entry point reflection: inputs, outputs, resources and slots", () => {
  const a = analyzeWgsl(fixture("ui-text.wgsl"));
  const r = writeMsl(a.checked!);
  const vs = r.entryPoints.find((e) => e.name === "vs_main")!;
  const fs = r.entryPoints.find((e) => e.name === "fs_main")!;
  expect(vs.stage).toBe("vertex");
  expect(vs.inputs.map((i) => [i.name, i.location])).toEqual([["positionPx", 0], ["uv", 1]]);
  expect(vs.outputs.map((i) => [i.name, i.builtin || i.location])).toEqual([["position", "position"], ["uv", 0]]);
  expect(vs.resources.map((x) => [x.name, x.kind, x.slot])).toEqual([["u", "uniform-buffer", 0]]);
  expect(fs.resources.map((x) => [x.name, x.kind, x.slot])).toEqual([["u", "uniform-buffer", 0], ["atlas", "texture", 0], ["atlasSampler", "sampler", 0]]);
  expect(vs.resources[0]!.byteSize).toBe(32);
});

test("explicit binding slots override the automatic ones", () => {
  const a = analyzeWgsl(fixture("ui-text.wgsl"));
  const r = writeMsl(a.checked!, { bindings: [{ group: 0, binding: 0, buffer: 3, texture: -1, sampler: -1 }, { group: 0, binding: 1, buffer: -1, texture: 5, sampler: -1 }, { group: 0, binding: 2, buffer: -1, texture: -1, sampler: 6 }] });
  expect(r.code).toContain("[[buffer(3)]]");
  expect(r.code).toContain("[[texture(5)]]");
  expect(r.code).toContain("[[sampler(6)]]");
  metalAccepts(r.code);
});

test("uniform layout: vec3 members, matrices, arrays keep the WGSL offsets (static_assert)", () => {
  const msl = compiles(SRC_LAYOUT);
  expect(msl).toContain("packed_float3 a;");
  expect(msl).toContain("static_assert(sizeof(U) == ");
  expect(msl).toContain("float3(u.a)");
});

test("integer division, remainder and shifts follow WGSL", () => {
  const msl = compiles(SRC_INTEGER);
  expect(msl).toContain("ntwg_div_i");
  expect(msl).toContain("ntwg_mod_u");
  expect(msl).toContain("& 31u");
});

test("float remainder uses fmod", () => {
  expect(compiles(SRC_FMOD)).toContain("metal::fmod");
});

test("control flow: for, while, switch, break, continue, nested", () => {
  compiles(SRC_CONTROL);
});

test("arrays, matrices, constructors, swizzles, dynamic indexing", () => {
  compiles(SRC_ARRAYS);
});

test("helper functions receive the resources they use", () => {
  const msl = compiles(SRC_HELPERS);
  expect(msl).toContain("tinted(float2 uv, constant U& u, texture2d<float> tex, sampler smp)");
});

test("multiple render targets, builtins and flat integers", () => {
  compiles(SRC_MRT);
});

test("interpolation attributes", () => {
  const msl = compiles(SRC_INTERP);
  expect(msl).toContain("center_no_perspective");
  expect(msl).toContain("centroid_perspective");
  expect(msl).toContain("flat");
});

test("builtin functions map to valid MSL", () => {
  compiles(SRC_BUILTINS);
});

test("texture builtins map to valid MSL", () => {
  compiles(SRC_TEXTURES);
});

test("reserved MSL names and shadowing are renamed", () => {
  expect(compiles(SRC_RESERVED)).toContain("kernel_(");
});

test("a struct used both as local and as stage IO keeps member order", () => {
  compiles(SRC_PAIR);
});

test("float literals are printed as the shortest f32 text", () => {
  const msl = compiles(SRC_FLOATS);
  expect(msl).toContain("0.1");
  expect(msl).toContain("1.0e-7");
  expect(msl).toContain("16777216.0");
  expect(msl).toContain("3.0e38");
  expect(msl).toContain("1234.5");
  expect(msl).toContain("0.0001");
});

test("writer refuses modules with errors", () => {
  const a = analyzeWgsl("fn f() -> f32 { return true; }");
  const r = writeMsl(a.checked!);
  expect(r.ok).toBe(false);
  expect(r.code).toBe("");
});
