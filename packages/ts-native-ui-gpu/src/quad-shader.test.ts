// The one shader of the UI through every writer of the translator: Metal, Vulkan (with the Khronos validator, where it is installed) and Direct3D.
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyzeWgsl, formatDiagnostic } from "@meedwire/native-webgpu/wgsl";
import { writeHlsl } from "@meedwire/native-webgpu/wgsl/hlsl";
import { writeMsl } from "@meedwire/native-webgpu/wgsl/msl";
import { writeSpirv } from "@meedwire/native-webgpu/wgsl/spirv";
import { FILTER_WGSL, QUAD_WGSL } from "./quad-shader.ts";

function read(code: string): NonNullable<ReturnType<typeof analyzeWgsl>["checked"]> {
  const analysis = analyzeWgsl(code);
  if (analysis.checked === null) throw new Error(analysis.diagnostics.map((d) => formatDiagnostic(d)).join("\n"));
  return analysis.checked;
}
const checked = read(QUAD_WGSL), filters = read(FILTER_WGSL);

test("Metal", () => {
  for (const module of [checked, filters]) {
    const msl = writeMsl(module);
    expect(msl.diagnostics).toEqual([]);
    expect(msl.code.length).toBeGreaterThan(100);
  }
});

test("Vulkan", () => {
  const folder = join(tmpdir(), "ntui-quad-shader");
  mkdirSync(folder, { recursive: true });
  for (const [module, entry] of [checked, filters].flatMap((module) => module.entryPoints.map((e) => [module, e.name] as const))) {
    const spirv = writeSpirv(module, entry);
    expect(spirv.diagnostics).toEqual([]);
    if (Bun.which("spirv-val") === null) continue;
    const path = join(folder, entry + ".spv"), bytes = Buffer.alloc(spirv.words.length * 4);
    spirv.words.forEach((word, i) => bytes.writeUInt32LE(word >>> 0, i * 4));
    writeFileSync(path, bytes);
    const verdict = Bun.spawnSync(["spirv-val", "--target-env", "vulkan1.0", path]);
    expect(verdict.stderr.toString() + verdict.stdout.toString()).toBe("");
  }
});

// "interpolation type SEMANTIC" of the members of a generated stage struct, in order.
function semantics(code: string, struct: string): string[] {
  const start = code.indexOf("struct " + struct + " {");
  return start < 0 ? [] : [...code.slice(start, code.indexOf("};", start)).matchAll(/^\s+(.*?\w+) \w+ : (\w+);$/gm)].map((m) => m[1] + " " + m[2]);
}
test("Direct3D: what the fragment stage reads is what the vertex stage writes, and every resource keeps its place", () => {
  for (const [module, vertex, fragment] of [[checked, "vs_main", "fs_main"], [filters, "vs_seen", "fs_patch"], [filters, "vs_seen", "fs_tint"], [filters, "vs_pass", "fs_blur"], [filters, "vs_pass", "fs_cast"]] as const) {
    const out = semantics(writeHlsl(module, vertex).code, "ntwg_" + vertex + "_out"), taken = semantics(writeHlsl(module, fragment).code, "ntwg_" + fragment + "_in");
    expect(out.length).toBeGreaterThan(1);
    expect(taken).toEqual(out);
  }
  for (const entry of filters.entryPoints) expect(writeHlsl(filters, entry.name).diagnostics).toEqual([]);
  const vs = writeHlsl(checked, "vs_main"), fs = writeHlsl(checked, "fs_main");
  expect([vs.diagnostics, fs.diagnostics, vs.profile, fs.profile]).toEqual([[], [], "vs_5_1", "ps_5_1"]);
  expect(semantics(vs.code, "ntwg_vs_main_out").length).toBeGreaterThan(1);
  expect(semantics(fs.code, "ntwg_fs_main_in")).toEqual(semantics(vs.code, "ntwg_vs_main_out"));
  for (const stage of [vs, fs]) {
    for (const r of stage.entryPoint?.resources ?? []) {
      expect(stage.code).toContain("register(" + (r.kind === "uniform-buffer" ? "b" : r.kind === "texture" ? "t" : "s") + r.binding + ", space" + r.group + ")");
    }
  }
  expect(vs.code).not.toContain("Sample(");
});
