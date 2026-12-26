// Development tool (a Bun script, not compiled by ntsc): writes the HLSL of every vertex and fragment entry point
// of the WGSL corpus to a directory, with the manifest tools/hlsl-check.c reads on a Windows PC:
//
//   bun run packages/native-webgpu/tools/hlsl-dump.ts <dir>
//
// Manifest lines (tab separated):  SHADER <file> <entry> <profile>   and   EXPECT <file> <path> <offset>
// where EXPECT carries the byte offset WGSL gives to a uniform member (the reflection of the compiled
// shader must say the same). Entry points the writer refuses go to refused.txt with the reason.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readFileSync } from "node:fs";
import { analyzeWgsl, formatDiagnostic } from "../src/wgsl/index.ts";
import { writeHlsl } from "../src/wgsl/hlsl.ts";
import { ACCEPT_CORPUS } from "../src/wgsl/corpus.ts";
import { DIFF_CORPUS } from "../src/wgsl/diff-corpus.ts";
import { EXPR_CASES, EXPR_STATIC, exprSource } from "../src/wgsl/expr-corpus.ts";
import type { Type } from "../src/wgsl/types.ts";

export interface HlslProgram {
  name: string;
  source: string;
}

export interface HlslDumpSummary {
  shaders: number;
  refused: { program: string; entry: string; reason: string }[];
  rejected: string[];
}

function slug(name: string): string {
  return name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// Leaf offsets of a uniform type as HLSL reflection names them.
function expectLines(prefix: string, ty: Type, base: number, out: string[]): void {
  if (ty.kind === "struct") {
    for (const m of ty.members) {
      const path = prefix === "" ? m.name : prefix + "." + m.name;
      if (m.ty.kind === "struct") expectLines(path, m.ty, base + m.offset, out);
      else if (m.ty.kind === "matrix" && m.ty.rows === 2) {
        for (let c = 0; c < m.ty.cols; c++) out.push(path + "_c" + c + "\t" + (base + m.offset + c * 8));
      } else out.push(path + "\t" + (base + m.offset));
    }
  }
}

export function dumpHlsl(dir: string, programs: HlslProgram[], manifest: string[], summary: HlslDumpSummary): void {
  mkdirSync(dir, { recursive: true });
  for (const p of programs) {
    const a = analyzeWgsl(p.source);
    if (!a.ok || a.checked === null) {
      summary.rejected.push(p.name);
      continue;
    }
    for (const e of a.checked.entryPoints) {
      if (e.stage !== "vertex" && e.stage !== "fragment") continue;
      const r = writeHlsl(a.checked, e.name);
      if (!r.ok || r.entryPoint === null) {
        for (const d of r.diagnostics) summary.refused.push({ program: p.name, entry: e.name, reason: formatDiagnostic(d) });
        continue;
      }
      const file = slug(p.name) + "-" + e.name + ".hlsl";
      writeFileSync(join(dir, file), r.code);
      manifest.push("SHADER\t" + file + "\t" + r.entryPoint.targetName + "\t" + r.profile);
      summary.shaders++;
      for (const res of r.entryPoint.resources) {
        if (res.kind !== "uniform-buffer") continue;
        const lines: string[] = [];
        if (res.type.kind === "struct") expectLines("", res.type, 0, lines);
        for (const l of lines) manifest.push("EXPECT\t" + file + "\t" + l);
      }
    }
  }
}

export function finishDump(dir: string, manifest: string[], summary: HlslDumpSummary): void {
  writeFileSync(join(dir, "manifest.txt"), manifest.join("\n") + "\n");
  const refused = summary.refused.map((r) => r.program + " " + r.entry + ": " + r.reason);
  writeFileSync(join(dir, "refused.txt"), refused.join("\n") + "\n");
  console.log("HLSL: " + summary.shaders + " shaders written, " + summary.refused.length + " refused, " + summary.rejected.length + " programs rejected by the WGSL checker");
}

// Uniform shapes whose HLSL packing differs from WGSL's unless the writer pads: what follows a vec3, a struct, an
// array or a matrix, and a scalar before a vector. The reflection of the compiled shader must give the WGSL offsets.
const LAYOUT_TAILS: { name: string; decl: string; use: string }[] = [
  { name: "f32-vec2", decl: "struct U { a: f32, b: vec2f }", use: "u.a + u.b.x + u.b.y" },
  { name: "f32-vec3", decl: "struct U { a: f32, b: vec3f }", use: "u.a + u.b.x + u.b.z" },
  { name: "vec3-f32", decl: "struct U { a: vec3f, s: f32 }", use: "u.a.z + u.s" },
  { name: "struct-tail", decl: "struct Inner { a: vec3f }\nstruct U { g: Inner, s: f32 }", use: "u.g.a.z + u.s" },
  { name: "array-vec3-tail", decl: "struct U { a: array<vec3f, 2>, s: f32 }", use: "u.a[1].z + u.s" },
  { name: "mat3-tail", decl: "struct U { m: mat3x3f, s: f32 }", use: "u.m[2].z + u.s" },
  { name: "array-struct-tail", decl: "struct E { a: vec4f, b: f32 }\nstruct U { e: array<E, 2>, s: f32 }", use: "u.e[1].b + u.s" },
  { name: "f32-mat2", decl: "struct U { s: f32, m: mat2x2f }", use: "u.s + u.m[1].y" },
  { name: "f32-vec2-vec3", decl: "struct U { a: f32, b: vec2f, c: vec3f, d: f32 }", use: "u.a + u.b.y + u.c.z + u.d" },
];

function layoutSource(decl: string, use: string): string {
  return decl + "\n@group(0) @binding(0) var<uniform> u: U;\n@vertex fn vs_main(@location(0) p: vec2f) -> @builtin(position) vec4f { return vec4f(p, 0.0, 1.0) * (" + use + "); }\n" +
    "@fragment fn fs_main() -> @location(0) vec4f { return vec4f(" + use + "); }\n";
}

export function corpusPrograms(): HlslProgram[] {
  const fixtures = resolve(import.meta.dir, "../fixtures/wgsl");
  const out: HlslProgram[] = [];
  for (const n of ["ui-box.wgsl", "ui-text.wgsl", "ui-image.wgsl"]) out.push({ name: "fixture-" + n, source: readFileSync(join(fixtures, n), "utf8") });
  for (const c of ACCEPT_CORPUS) out.push({ name: "accept-" + c.name, source: c.source });
  for (const c of EXPR_CASES) out.push({ name: "expr-" + c.name, source: exprSource(c) });
  for (const c of EXPR_STATIC) out.push({ name: "static-" + c.name, source: c.source });
  for (const c of DIFF_CORPUS) out.push({ name: "diff-" + c.name, source: c.source });
  for (const c of LAYOUT_TAILS) out.push({ name: "layout-" + c.name, source: layoutSource(c.decl, c.use) });
  return out;
}

if (import.meta.main) {
  const dir = process.argv[2];
  if (dir === undefined) {
    console.log("usage: bun run hlsl-dump.ts <dir>");
    process.exit(1);
  }
  const manifest: string[] = [];
  const summary: HlslDumpSummary = { shaders: 0, refused: [], rejected: [] };
  dumpHlsl(dir, corpusPrograms(), manifest, summary);
  finishDump(dir, manifest, summary);
}
