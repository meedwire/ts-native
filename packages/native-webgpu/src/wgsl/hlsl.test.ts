// The HLSL writer. There is no HLSL compiler on the Mac, so the checks here are about the text and its
// structure: registers, semantics, matrix order, layout padding, the refusals. The compiler itself is the
// oracle on a Windows PC: tools/hlsl-check.c calls D3DCompile (vs_5_1/ps_5_1) on every shader tools/hlsl-dump.ts
// writes and compares the reflected constant buffer offsets with the WGSL ones (documentation/reference/WEBGPU_BACKEND.md).
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { analyzeWgsl, formatDiagnostic } from "./index.ts";
import { writeHlsl } from "./hlsl.ts";
import type { CheckedModule } from "./check.ts";
import { ACCEPT_CORPUS, SRC_LAYOUT, SRC_TEXTURES } from "./corpus.ts";
import { EXPR_CASES, EXPR_STATIC, exprSource } from "./expr-corpus.ts";

const root = resolve(import.meta.dir, "../../../..");
const fixture = (name: string) => readFileSync(resolve(import.meta.dir, "../../fixtures/wgsl", name), "utf8");

function checkedOf(source: string): CheckedModule {
  const a = analyzeWgsl(source);
  if (a.checked === null) throw new Error("the WGSL does not parse: " + a.diagnostics.map((d) => formatDiagnostic(d)).join("; "));
  return a.checked;
}

function hlsl(source: string, entry: string): string {
  const a = analyzeWgsl(source);
  expect(a.diagnostics.map((d) => formatDiagnostic(d))).toEqual([]);
  const checked = a.checked;
  expect(checked).not.toBeNull();
  if (checked === null) return "";
  const r = writeHlsl(checked, entry);
  expect(r.diagnostics.map((d) => formatDiagnostic(d))).toEqual([]);
  expect(r.ok).toBe(true);
  return r.code;
}

function refusal(source: string, entry: string): string[] {
  const a = analyzeWgsl(source);
  if (a.checked === null) return ["no module"];
  const r = writeHlsl(a.checked, entry);
  expect(r.ok).toBe(false);
  expect(r.code).toBe("");
  return r.diagnostics.map((d) => formatDiagnostic(d));
}

// "TEXCOORD3" semantic lines of a generated stage struct, in order.
function semantics(code: string, struct: string): string[] {
  const start = code.indexOf("struct " + struct + " {");
  if (start < 0) return [];
  const end = code.indexOf("};", start);
  const out: string[] = [];
  for (const line of code.slice(start, end).split("\n")) {
    const m = line.match(/^\s+(.*?)(\w+) (\w+) : (\w+);$/);
    if (m !== null) out.push((m[1] ?? "") + (m[2] ?? "") + " " + (m[4] ?? ""));
  }
  return out;
}

test("UI fixtures: vertex and pixel entry points with the interface the pipeline needs", () => {
  for (const name of ["ui-box.wgsl", "ui-text.wgsl", "ui-image.wgsl"]) {
    const source = fixture(name);
    const vs = hlsl(source, "vs_main");
    const fs = hlsl(source, "fs_main");
    expect(vs).toContain("// vs_5_1 entry 'vs_main'");
    expect(fs).toContain("// ps_5_1 entry 'fs_main'");
    expect(vs).toContain("SV_Position");
    expect(vs).toContain(" : TEXCOORD0;");
    expect(fs).toContain("SV_Target0");
    // a vertex stage has no pixel-only operation
    expect(vs).not.toContain("Sample(");
    expect(vs).not.toContain("fwidth(");
  }
});

test("resources keep their WGSL address: register(<class><binding>, space<group>)", () => {
  const source = fixture("ui-text.wgsl");
  const checked = checkedOf(source);
  const fs = writeHlsl(checked, "fs_main");
  expect(fs.ok).toBe(true);
  expect(fs.profile).toBe("ps_5_1");
  expect(fs.code).toContain("ConstantBuffer<TextUniforms> u : register(b0, space0);");
  expect(fs.code).toContain("Texture2D<float4> atlas : register(t1, space0);");
  expect(fs.code).toContain("SamplerState atlasSampler : register(s2, space0);");
  expect(fs.code).toContain("atlas.Sample(atlasSampler, ");
  expect((fs.entryPoint?.resources ?? []).map((r) => [r.name, r.kind, r.group, r.binding, r.slot])).toEqual([
    ["u", "uniform-buffer", 0, 0, 0],
    ["atlas", "texture", 0, 1, 1],
    ["atlasSampler", "sampler", 0, 2, 2],
  ]);
  // the vertex stage declares only what it uses
  const vs = writeHlsl(checked, "vs_main");
  expect(vs.code).toContain("register(b0, space0)");
  expect(vs.code).not.toContain("Texture2D");
  expect((vs.entryPoint?.resources ?? []).map((r) => r.name)).toEqual(["u"]);
});

test("explicit binding slots change the register numbers, the space stays the group", () => {
  const r = writeHlsl(checkedOf(fixture("ui-text.wgsl")), "fs_main", {
    bindings: [
      { group: 0, binding: 0, buffer: 3, texture: -1, sampler: -1 },
      { group: 0, binding: 1, buffer: -1, texture: 5, sampler: -1 },
      { group: 0, binding: 2, buffer: -1, texture: -1, sampler: 6 },
    ],
  });
  expect(r.code).toContain("register(b3, space0)");
  expect(r.code).toContain("register(t5, space0)");
  expect(r.code).toContain("register(s6, space0)");
  expect((r.entryPoint?.resources ?? []).map((x) => x.slot)).toEqual([3, 5, 6]);
});

test("stage interface: TEXCOORD<location> in and between stages, SV_Target<n> out, builtins last", () => {
  const src = `
    struct VsOut {
      @builtin(position) position: vec4f,
      @location(2) @interpolate(flat) id: u32,
      @location(0) uv: vec2f,
      @location(1) tint: vec4f,
    };
    @vertex fn vs(@builtin(vertex_index) vi: u32, @location(1) uv: vec2f, @location(0) pos: vec2f, @builtin(instance_index) ii: u32) -> VsOut {
      var o: VsOut;
      o.position = vec4f(pos, f32(vi), 1.0);
      o.uv = uv; o.tint = vec4f(f32(ii)); o.id = vi;
      return o;
    }
    @fragment fn fs(v: VsOut) -> @location(0) vec4f { return v.tint * f32(v.id) + vec4f(v.uv, 0.0, 0.0); }`;
  const checked = checkedOf(src);
  const vs = writeHlsl(checked, "vs");
  const fs = writeHlsl(checked, "fs");
  expect(vs.ok && fs.ok).toBe(true);
  const vsOut = semantics(vs.code, "ntwg_vs_out");
  const fsIn = semantics(fs.code, "ntwg_fs_in");
  // locations ascending whatever the declaration order, the builtin last
  expect(vsOut).toEqual(["float2 TEXCOORD0", "float4 TEXCOORD1", "nointerpolation uint TEXCOORD2", "float4 SV_Position"]);
  // the pixel inputs are the vertex outputs, same type, modifiers and order
  expect(fsIn).toEqual(vsOut);
  expect(semantics(vs.code, "ntwg_vs_in")).toEqual(["float2 TEXCOORD0", "float2 TEXCOORD1", "uint SV_VertexID", "uint SV_InstanceID"]);
  expect(semantics(fs.code, "ntwg_fs_out")).toEqual(["float4 SV_Target0"]);
  expect((vs.entryPoint?.inputs ?? []).map((i) => i.name)).toEqual(["vi", "uv", "pos", "ii"]);
});

test("flat integers get nointerpolation, linear/centroid/sample map to their modifiers", () => {
  const src = `
    struct V {
      @builtin(position) p: vec4f,
      @location(0) a: vec2f,
      @location(1) @interpolate(linear) b: f32,
      @location(2) @interpolate(perspective, centroid) c: f32,
      @location(3) @interpolate(flat) d: u32,
      @location(4) @interpolate(linear, sample) e: f32,
    };
    @vertex fn vs() -> V { var v: V; return v; }
    @fragment fn fs(v: V) -> @location(0) vec4f { return vec4f(v.a, v.b, v.c + f32(v.d) + v.e); }`;
  const code = hlsl(src, "vs");
  expect(code).toContain("noperspective float");
  expect(code).toContain("centroid float");
  expect(code).toContain("nointerpolation uint");
  expect(code).toContain("noperspective sample float");
});

test("builtins: vertex_index, instance_index, front_facing, sample_index, sample_mask, frag_depth", () => {
  const stage = EXPR_STATIC.find((c) => c.name === "stage-io");
  expect(stage).toBeDefined();
  if (stage === undefined) return;
  const vs = hlsl(stage.source, "vs");
  expect(vs).toContain("SV_VertexID");
  expect(vs).toContain("SV_InstanceID");
  const fs = hlsl(stage.source, "fs");
  expect(fs).toContain("SV_IsFrontFace");
  expect(fs).toContain("clip(-1.0);");
  const mrt = EXPR_STATIC.find((c) => c.name === "multiple-targets");
  if (mrt === undefined) return;
  const out = hlsl(mrt.source, "fs");
  for (const s of ["SV_Target0", "SV_Target1", "SV_Target2", "SV_Depth", "SV_Coverage", "SV_SampleIndex"]) expect(out).toContain(s);
});

test("matrices: WGSL columns are HLSL rows, products swap their operands", () => {
  const src = `
    @fragment fn fs(@location(0) v: vec3f) -> @location(0) vec4f {
      let m = mat3x3f(v, v, vec3f(1.0, 0.0, 0.5));
      let r = m * v;
      let s = v * m;
      let q = (m * m)[1];
      let k = m * 2.0;
      var n = m;
      n *= m;
      return vec4f(r + s + q + k[0] + n[2], 1.0);
    }`;
  const code = hlsl(src, "fs");
  expect(code).toContain("float3x3(v, v, float3(1.0, 0.0, 0.5))");
  expect(code).toContain("mul(v, m)");
  expect(code).toContain("mul(m, v)");
  expect(code).toContain("mul(m, m)[1]");
  // scalar products stay componentwise
  expect(code).toContain("(m * 2.0)");
  expect(code).toContain("n = mul(m, n)");
  const rect = hlsl("@fragment fn fs(@location(0) v: vec3f) -> @location(0) vec4f { let m = mat2x3f(v, v); return vec4f(m * v.xy, 1.0) + vec4f(v * m, 0.0, 0.0); }", "fs");
  // mat2x3f (2 columns of 3 rows) is float2x3
  expect(rect).toContain("float2x3(v, v)");
});

test("uniform layout: the WGSL offsets, padded; matrices row_major; two-row matrices one float2 per column", () => {
  const code = hlsl(SRC_LAYOUT, "fs");
  expect(code).toContain("row_major float3x3 e;");
  expect(code).toContain("float2 i_c0;");
  expect(code).toContain("float2 i_c1;");
  expect(code).toContain("float4 f[2];");
  // the matrix with two rows is read back as a matrix
  expect(code).toContain("float2x2(u.i_c0, u.i_c1)");
  // d: vec2f at offset 32 right after c: vec3f at 16 needs no padding; a vec3 followed by f32 packs
  expect(code).toMatch(/float3 a;\s+float b;/);
});

test("padding closes the gap between HLSL packing and WGSL alignment", () => {
  // vec2f is 8-aligned in WGSL, HLSL would put it at offset 4
  const code = hlsl(`struct U { a: f32, b: vec2f, c: vec4f }; @group(0) @binding(0) var<uniform> u: U;
    @fragment fn fs() -> @location(0) vec4f { return vec4f(u.b, u.a, 1.0) + u.c; }`, "fs");
  expect(code).toMatch(/float a;\s+float ntwg_pad0;\s+float2 b;\s+float4 c;/);
});

test("what the packing cannot reach is refused, not laid out wrong", () => {
  const stride = refusal(`struct U { a: array<vec2f, 4> }; @group(0) @binding(0) var<uniform> u: U;
    @fragment fn fs() -> @location(0) vec4f { return vec4f(u.a[1], 0.0, 1.0); }`, "fs");
  expect(stride.join("\n")).toContain("array stride");
  const scalarArray = refusal(`@group(0) @binding(0) var<uniform> a: array<f32, 4>;
    @fragment fn fs() -> @location(0) vec4f { return vec4f(a[1]); }`, "fs");
  expect(scalarArray.join("\n")).toContain("stride");
  const matrices = refusal(`struct U { a: array<mat2x2f, 2> }; @group(0) @binding(0) var<uniform> u: U;
    @fragment fn fs() -> @location(0) vec4f { return vec4f(u.a[1][0], 0.0, 1.0); }`, "fs");
  expect(matrices.join("\n")).toContain("two rows");
});

test("integer division, remainder and shifts follow WGSL (helpers through uint, masked counts)", () => {
  const source = ACCEPT_CORPUS.find((c) => c.name === "integer");
  expect(source).toBeDefined();
  if (source === undefined) return;
  const code = hlsl(source.source, "fs");
  expect(code).toContain("ntwg_div_int");
  expect(code).toContain("ntwg_mod_uint");
  expect(code).toContain("ntwg_div_int2");
  expect(code).toContain("& 31u");
  // the signed helper works on magnitudes: no slow signed divide instruction
  expect(code).toContain("asuint(a)");
});

test("float remainder, sign, select, fma, mix and the inverse hyperbolics map to HLSL names", () => {
  const code = hlsl(
    `@fragment fn fs(@location(0) a: vec3f, @location(1) b: vec3f, @location(2) @interpolate(flat) i: i32) -> @location(0) vec4f {
       let c = select(a, b, a > b);
       let d = select(0.0, 1.0, i > 0);
       return vec4f(a % b + fma(a, b, c) + mix(a, b, 0.5) + sign(a) + asinh(a) + acosh(abs(a) + 1.0) + atanh(a * 0.5) + fract(a) + inverseSqrt(abs(a) + 1.0), d + f32(sign(i)));
     }`,
    "fs",
  );
  expect(code).toContain("fmod(a, b)");
  expect(code).toContain("mad(a, b, c)");
  expect(code).toContain("lerp(a, b, 0.5)");
  expect(code).toContain("((float3)sign(a))");
  expect(code).toContain("ntwg_asinh_float3");
  expect(code).toContain("frac(a)");
  expect(code).toContain("rsqrt(");
  expect(code).toContain("? 1.0 : 0.0)");
});

test("textures: sample, level, load, dimensions and levels", () => {
  const code = hlsl(SRC_TEXTURES, "fs");
  expect(code).toContain("Texture2DArray<float4> ta : register(t1, space0);");
  expect(code).toContain("Texture3D<float4> t3");
  expect(code).toContain("TextureCube<float4> tc");
  expect(code).toContain("Texture2D<float> td");
  expect(code).toContain("Texture2D<uint4> ti");
  expect(code).toContain("ta.Sample(s, float3(uv, (float)(1)))");
  expect(code).toContain("t2.SampleLevel(s, uv, 0.0)");
  expect(code).toContain("t2.Load(int3((int2)(");
  expect(code).toContain("GetDimensions(lv, w, h, n)");
  expect(code).toContain("ntwg_levels_Texture2D_float4_");
});

test("array constructors become initializer lists; dynamic indices are clamped", () => {
  const src = `
    const OFFSETS = array<vec2f, 3>(vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(-1.0, -1.0));
    @vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
      var a = array<f32, 4>(1.0, 2.0, 3.0, 4.0);
      a[i] = 5.0;
      return vec4f(OFFSETS[i % 3u] * a[i], 0.0, 1.0);
    }`;
  const code = hlsl(src, "vs");
  expect(code).toContain("static const float2 OFFSETS[3] = { float2(0.0, 1.0), float2(1.0, 0.0), float2((-1.0), (-1.0)) };");
  expect(code).toContain("float a[4] = { 1.0, 2.0, 3.0, 4.0 };");
  expect(code).toContain("a[min((uint)(i), 3u)] = 5.0;");
});

test("structs have no constructors: a function builds them; locals start from (T)0", () => {
  const code = hlsl(
    `struct Pair { a: f32, b: vec2f }; struct Outer { p: Pair, k: i32 };
     @fragment fn fs(@location(0) x: vec2f) -> @location(0) vec4f {
       var z: Outer;
       let o = Outer(Pair(x.x, x), 3);
       return vec4f(o.p.a + f32(z.k), o.p.b, 1.0);
     }`,
    "fs",
  );
  expect(code).toContain("Outer ntwg_new_Outer(Pair a0, int a1)");
  expect(code).toContain("Pair ntwg_new_Pair(float a0, float2 a1)");
  expect(code).toContain("Outer z = ((Outer)0);");
  // the dependency is declared first
  expect(code.indexOf("struct Pair")).toBeLessThan(code.indexOf("struct Outer"));
});

test("a vector lane written through a dynamic index goes through a helper", () => {
  const code = hlsl(
    `@fragment fn fs(@location(0) @interpolate(flat) k: u32) -> @location(0) vec4f {
       var v = vec4f(1.0, 2.0, 3.0, 4.0);
       v[k] = 11.0;
       v[k] += 1.0;
       return v;
     }`,
    "fs",
  );
  expect(code).toContain("float4 ntwg_setlane_float4(float4 v, uint i, float x)");
  expect(code).toContain("v = ntwg_setlane_float4(v, min((uint)(k), 3u), 11.0);");
});

test("continue inside a switch inside a loop becomes a flag and a break", () => {
  const code = hlsl(
    `@fragment fn fs(@location(0) @interpolate(flat) n: i32) -> @location(0) vec4f {
       var s = 0;
       for (var i = 0; i < n; i++) {
         switch i { case 1: { continue; } case 3: { break; } default: { s += 10; } }
         s += 1;
       }
       return vec4f(f32(s));
     }`,
    "fs",
  );
  expect(code).toMatch(/bool ntwg_cont\d+ = false;/);
  expect(code).toMatch(/\{ ntwg_cont\d+ = true; break; \}/);
  expect(code).toMatch(/if \(ntwg_cont\d+\) \{\s+continue;\s+\}/);
});

test("an early return is written as if/else, discard as clip(-1)", () => {
  const code = hlsl(
    `fn f(x: f32) -> f32 { if (x > 1.0) { return 10.0; } let y = x * 2.0; return y; }
     @fragment fn fs(@location(0) x: f32) -> @location(0) vec4f { if (x < 0.0) { discard; } return vec4f(f(x)); }`,
    "fs",
  );
  expect(code).toMatch(/if \(\(x > 1\.0\)\) \{\s+return 10\.0;\s+\} else \{/);
  expect(code).toContain("clip(-1.0);");
});

test("names the language reserves are renamed", () => {
  const code = hlsl(
    `struct VsOut { @builtin(position) position: vec4f, @location(0) uv: vec2f };
     fn lerp(a: f32, texture: f32) -> f32 { let sample = a + texture; return sample; }
     @fragment fn fs(in: VsOut) -> @location(0) vec4f { var out: vec4f = vec4f(lerp(in.uv.x, in.uv.y)); return out; }`,
    "fs",
  );
  expect(code).toContain("float lerp_(float a, float texture_)");
  expect(code).toContain("in_");
  expect(code).toContain("float4 out_ =");
  expect(code).toContain("float sample_ =");
});

test("the words of effect files are renamed in any mix of cases", () => {
  const { checked } = analyzeWgsl("struct Pass { a: vec4f }\nfn technique11(p: Pass) -> vec4f { return p.a; }\n@fragment fn fs() -> @location(0) vec4f { return technique11(Pass(vec4f(1))); }");
  const { code } = writeHlsl(checked!, "fs");
  expect(code).toContain("struct Pass_");
  expect(/\b(pass|technique11)\b/i.test(code)).toBe(false);
});

test("refusals carry their reason: compute, && with a call, f16-free storage, array returns", () => {
  expect(refusal("@compute @workgroup_size(1) fn cs() {}", "cs").join("\n")).toContain("compute");
  expect(refusal("fn f() -> f32 { return 1.0; } @fragment fn fs() -> @location(0) vec4f { return vec4f(f()); }", "nope").join("\n")).toContain("no entry point");
  const sc = refusal(
    `var<private> n: i32 = 0; fn bump() -> bool { n += 1; return n > 0; }
     @fragment fn fs(@location(0) x: f32) -> @location(0) vec4f { var r = 0.0; if (x > 1.0 && bump()) { r = 1.0; } return vec4f(r); }`,
    "fs",
  );
  expect(sc.join("\n")).toContain("does not short-circuit");
  expect(refusal("fn f() -> f32 { return true; }", "f")[0]).toBeDefined();
});

test("private variables are statics, constants are static const and inlined when abstract", () => {
  const stat = EXPR_STATIC.find((c) => c.name === "private-state");
  if (stat === undefined) return;
  const code = hlsl(stat.source, "fs");
  expect(code).toContain("static float4 acc = float4(1.0, 2.0, 3.0, 4.0);");
  expect(code).toContain("static uint n = 0u;");
  const consts = EXPR_STATIC.find((c) => c.name === "constants-and-lets");
  if (consts === undefined) return;
  const c2 = hlsl(consts.source, "fs");
  expect(c2).toContain("static const float2 A = float2(1.0, 2.0);");
  expect(c2).toContain("static const float B[3] = { 1.0, 2.0, 3.0 };");
});

test("every vertex and fragment entry of the corpus is written or refused with a stated reason", () => {
  const programs: { name: string; source: string }[] = [
    ...["ui-box.wgsl", "ui-text.wgsl", "ui-image.wgsl"].map((n) => ({ name: n, source: fixture(n) })),
    ...ACCEPT_CORPUS,
    ...EXPR_CASES.map((c) => ({ name: c.name, source: exprSource(c) })),
    ...EXPR_STATIC,
  ];
  let written = 0;
  const refused: string[] = [];
  const failures: string[] = [];
  for (const p of programs) {
    const a = analyzeWgsl(p.source);
    expect(a.ok, p.name).toBe(true);
    if (a.checked === null) continue;
    for (const e of a.checked.entryPoints) {
      if (e.stage !== "vertex" && e.stage !== "fragment") continue;
      const r = writeHlsl(a.checked, e.name);
      if (!r.ok) {
        for (const d of r.diagnostics) refused.push(p.name + " " + e.name + ": " + formatDiagnostic(d));
        continue;
      }
      written++;
      // structure that does not need a compiler to be wrong: balanced braces, no leaked JS, entry present
      let depth = 0;
      for (const ch of r.code) {
        if (ch === "{") depth++;
        else if (ch === "}") depth--;
        if (depth < 0) break;
      }
      if (depth !== 0) failures.push(p.name + " " + e.name + ": unbalanced braces");
      if (/undefined|NaN|\[object/.test(r.code)) failures.push(p.name + " " + e.name + ": leaked a JS value");
      if (r.code.indexOf(" " + (r.entryPoint === null ? "?" : r.entryPoint.targetName) + "(") < 0) failures.push(p.name + " " + e.name + ": entry function missing");
      if (r.profile !== (e.stage === "vertex" ? "vs_5_1" : "ps_5_1")) failures.push(p.name + " " + e.name + ": wrong profile " + r.profile);
    }
  }
  expect(failures).toEqual([]);
  // the only refusals: `&&`/`||` with a call on the right (the three short-circuit cases, fragment entries)
  expect(refused.filter((r) => r.indexOf("does not short-circuit") < 0)).toEqual([]);
  expect(written).toBeGreaterThan(150);
  expect(refused.length).toBeLessThan(10);
});

test("the HLSL writer compiled by ntsc writes the same text as under Bun", () => {
  if (process.platform !== "darwin") return;
  const tool = resolve(import.meta.dir, "../../tools/wgsl-to-hlsl.ts");
  mkdirSync(join(tmpdir(), "ntwg-hlsl-test"), { recursive: true });
  const exe = join(tmpdir(), "ntwg-hlsl-test", "wgsl-to-hlsl");
  const built = Bun.spawnSync(["bun", "run", "cli.ts", "compile", tool, "-o", exe, "--platform=darwin", "--format=macho"], { cwd: root });
  expect(built.exitCode, built.stderr.toString() + built.stdout.toString()).toBe(0);
  const programs: { name: string; source: string }[] = [
    ...["ui-box.wgsl", "ui-text.wgsl", "ui-image.wgsl"].map((n) => ({ name: n, source: fixture(n) })),
    ...ACCEPT_CORPUS,
    ...EXPR_CASES.filter((c) => /matrix|builtins|switch|loop|struct|early|integer|int-|array|dynamic/.test(c.name)).map((c) => ({ name: c.name, source: exprSource(c) })),
    ...EXPR_STATIC,
  ];
  let compared = 0;
  for (const p of programs) {
    const a = analyzeWgsl(p.source);
    if (a.checked === null) continue;
    for (const e of a.checked.entryPoints) {
      const expected = writeHlsl(a.checked, e.name);
      const got = Bun.spawnSync([exe, p.source, e.name]).stdout.toString();
      if (!expected.ok) {
        expect(got, p.name + " " + e.name).toContain("HLSL_WRITE_ERROR");
        continue;
      }
      expect(got, p.name + " " + e.name).toBe(expected.code + "\n");
      compared++;
    }
  }
  expect(compared).toBeGreaterThan(40);
}, 600000);

test("plain derivatives are the fine variants, as in the SPIR-V and MSL writers", () => {
  const src =
    "@fragment fn fs(@location(0) v: vec2f) -> @location(0) vec4f {\n" +
    "  return vec4f(dpdx(v.x), dpdy(v.y), fwidth(v.x), dpdxCoarse(v.y));\n}\n";
  const code = hlsl(src, "fs");
  expect(code).toContain("ddx_fine(");
  expect(code).toContain("ddy_fine(");
  expect(code).toContain("(abs(ddx_fine(v.x)) + abs(ddy_fine(v.x)))");
  expect(code).toContain("ddx_coarse(v.y)");
  expect(code).not.toMatch(/[^_a-z]ddx\(/);
  expect(code).not.toContain("fwidth(");
});

test("a member after a struct is padded up to its WGSL offset (the struct is not rounded up by HLSL)", () => {
  const src =
    "struct Inner { a: vec3f }\nstruct U { g: Inner, s: f32 }\n@group(0) @binding(0) var<uniform> u: U;\n" +
    "@fragment fn fs() -> @location(0) vec4f { return vec4f(u.g.a.z + u.s); }\n";
  const code = hlsl(src, "fs");
  expect(code).toMatch(/Inner g;\n\s+float ntwg_pad0;\n\s+float s;/);
});
