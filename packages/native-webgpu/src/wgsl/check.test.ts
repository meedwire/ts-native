import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { analyzeWgsl, formatDiagnostic } from "./index.ts";

const fixture = (name: string) => readFileSync(resolve(import.meta.dir, "../../fixtures/wgsl", name), "utf8");

function errors(source: string): string[] {
  return analyzeWgsl(source).diagnostics.map((d) => formatDiagnostic(d));
}

function accepts(source: string): void {
  const a = analyzeWgsl(source);
  expect(a.diagnostics.map((d) => formatDiagnostic(d))).toEqual([]);
  expect(a.ok).toBe(true);
}

function rejects(source: string, fragment: string): void {
  const e = errors(source);
  expect(e.length).toBeGreaterThan(0);
  expect(e.join("\n")).toContain(fragment);
}

test("UI shader corpus type-checks with no diagnostics", () => {
  for (const name of ["ui-box.wgsl", "ui-text.wgsl", "ui-image.wgsl"]) {
    const a = analyzeWgsl(fixture(name));
    expect(a.diagnostics.map((d) => formatDiagnostic(d))).toEqual([]);
    expect(a.checked!.entryPoints.map((f) => f.name)).toEqual(["vs_main", "fs_main"]);
  }
});

test("abstract literals concretize from context", () => {
  accepts("fn f() -> f32 { let a = 1; let b = 2.0; let c: f32 = 1; let d = vec2(1, 2.5); return f32(a) + b + c + d.x; }");
  accepts("const K = 4; fn f() -> u32 { var a: array<f32, K>; return u32(K) + 2u; }");
  accepts("fn f(x: f32) -> f32 { return x * 2 + 1; }");
  rejects("fn f(x: f32) -> f32 { return x * 2u; }", "cannot apply '*'");
  rejects("fn f() { let x: i32 = 1.5; }", "cannot initialize 'i32'");
  rejects("fn f() { let x: u32 = -1; }", "cannot be represented as 'u32'");
  rejects("fn f() { let x = 4294967296u; }", "cannot be represented as 'u32'");
});

test("abstract-int division folds before conversion", () => {
  const a = analyzeWgsl("fn f() -> f32 { return 7 / 2; }");
  expect(a.ok).toBe(true);
  const ret = a.checked!.fns[0]!.body.stmts[0]!;
  expect(ret.kind).toBe("Return");
  if (ret.kind === "Return") {
    expect(ret.value!.constValue).toBe(3);
    expect(ret.value!.ty!.kind).toBe("scalar");
  }
});

test("vectors, swizzles, matrices", () => {
  accepts("fn f(v: vec4f, m: mat4x4f) -> vec4f { let a = v.xy + v.zw; let b = m * v; let c = v.rgb * 2.0; return vec4f(a, c.xy) + b; }");
  accepts("fn f(a: vec3f, b: vec3f) -> vec3f { return cross(a, b) + normalize(a) * dot(a, b); }");
  rejects("fn f(v: vec2f) -> f32 { return v.z; }", "out of range");
  rejects("fn f(v: vec2f) -> f32 { return v.xr; }", "invalid swizzle");
  rejects("fn f(a: vec2f, b: vec3f) -> vec2f { return a + b; }", "cannot apply '+'");
  rejects("fn f(m: mat2x2f, v: vec3f) -> vec3f { return m * v; }", "cannot apply '*'");
  accepts("fn f(v: vec4f) -> f32 { var x = v; x.y = 1.0; return x.y; }");
  rejects("fn f(v: vec4f) { var x = v; x.xy = vec2f(1.0); }", "more than one component");
});

test("functions: arguments, returns, recursion, missing return", () => {
  accepts("fn g(a: f32, b: vec2f) -> f32 { return a + b.x; } fn f() -> f32 { return g(1, vec2f(2.0)); }");
  rejects("fn g(a: f32) -> f32 { return a; } fn f() -> f32 { return g(1.0, 2.0); }", "takes 1 argument");
  rejects("fn g(a: f32) -> f32 { return a; } fn f() -> f32 { return g(vec2f(1.0)); }", "expects 'f32'");
  rejects("fn g(a: f32) -> f32 { return g(a); }", "recursive");
  rejects("fn g(a: bool) -> f32 { if a { return 1.0; } }", "every path");
  accepts("fn g(a: bool) -> f32 { if a { return 1.0; } else { return 2.0; } }");
  rejects("fn g() { return 1; }", "does not return a value");
  rejects("fn g() -> f32 { return; }", "must return a value");
});

test("assignment and mutability", () => {
  accepts("fn f() { var a = 1; a += 2; a++; a = a * 3; }");
  rejects("fn f() { let a = 1; a = 2; }", "not a 'var'");
  rejects("fn f(p: f32) { p = 1.0; }", "parameter");
  rejects("const K = 1; fn f() { K = 2; }", "constant");
  rejects("fn f() { var a = 1u; a += 1.0; }", "cannot apply '+'");
  rejects("fn f() { var a = 1.0; a++; }", "i32 or u32");
  accepts("fn f() { _ = 1 + 2; }");
});

test("control flow", () => {
  accepts("fn f(n: i32) -> i32 { var s = 0; for (var i = 0; i < n; i++) { if i == 2 { continue; } s += i; } while (s > 100) { s -= 1; break; } return s; }");
  rejects("fn f() { break; }", "outside");
  rejects("fn f() { continue; }", "outside");
  rejects("fn f(x: f32) { if x { } }", "must be bool");
  accepts("fn f(x: i32) -> i32 { switch x { case 0, 1: { return 1; } case 2: { return 2; } default: { return 3; } } }");
  rejects("fn f(x: i32) { switch x { case 1: { } case 1: { } default: { } } }", "duplicate case");
  rejects("fn f(x: i32) { switch x { case 1: { } } }", "exactly one 'default'");
});

test("scoping: shadowing, redeclaration, unresolved", () => {
  accepts("fn f() -> i32 { let x = 1; { let x = x + 1; return x; } }");
  rejects("fn f() { let x = 1; let x = 2; }", "redeclaration");
  rejects("fn f() -> i32 { return y; }", "unresolved identifier 'y'");
  rejects("fn f() -> i32 { return g(); }", "unresolved function 'g'");
  rejects("fn f() {} fn f() {}", "redeclaration");
});

test("structs: members, constructors, layout", () => {
  accepts("struct S { a: f32, b: vec3f, c: f32 }; fn f() -> f32 { let s = S(1.0, vec3f(2.0), 3.0); return s.a + s.b.x + s.c; }");
  rejects("struct S { a: f32 }; fn f() -> f32 { let s = S(1.0); return s.q; }", "no member 'q'");
  rejects("struct S { a: f32 }; fn f() { let s = S(1.0, 2.0); }", "has 1 members");
  rejects("struct S { a: S }; fn f() {}", "contains itself");
  const a = analyzeWgsl("struct S { a: f32, b: vec3f, c: f32 };");
  const s = a.checked!.structs[0]!.ty!;
  expect(s.members.map((m) => m.offset)).toEqual([0, 16, 28]);
  expect(s.size).toBe(32);
  expect(s.align).toBe(16);
});

test("builtin functions", () => {
  accepts("fn f(x: f32, v: vec2f) -> f32 { return clamp(x, 0, 1) + min(v.x, 1) + max(x, v.y) + abs(x) + length(v) + mix(x, 1, 0.5) + smoothstep(0, 1, x) + floor(x) + sqrt(x) + pow(x, 2); }");
  accepts("fn f(v: vec2f) -> vec2f { return mix(v, vec2f(1.0), 0.5); }");
  accepts("fn f(a: i32, b: i32) -> i32 { return min(a, b) + max(a, 2) + abs(a); }");
  rejects("fn f(a: i32) -> i32 { return sqrt(a); }", "does not accept 'i32'");
  rejects("fn f(a: f32, b: i32) -> f32 { return min(a, b); }", "same type");
  rejects("fn f() -> f32 { return nope(1.0); }", "unresolved function");
  accepts("fn f(c: bool) -> f32 { return select(1.0, 2.0, c); }");
  rejects("fn f(c: f32) -> f32 { return select(1.0, 2.0, c); }", "condition must be bool");
  rejects("fn f() { abs(1.0); }", "must be used");
});

test("uniform buffers and resources", () => {
  accepts("struct U { a: vec4f }; @group(0) @binding(0) var<uniform> u: U; fn f() -> vec4f { return u.a; }");
  rejects("struct U { a: vec4f }; @group(0) var<uniform> u: U;", "needs @group and @binding");
  // Tint accepts this: the uniform array stride rule was relaxed (uniform_buffer_standard_layout).
  accepts("@group(0) @binding(0) var<uniform> u: array<f32, 4>;");
  accepts("@group(0) @binding(0) var<uniform> u: array<vec4f, 4>;");
  rejects("struct U { a: f32 }; @group(0) @binding(0) var<uniform> u: U; fn f() { u.a = 1.0; }", "read-only");
  rejects("@group(0) @binding(0) var t: f32;", "texture or sampler");
  rejects("@group(0) @binding(0) var<storage> s: array<f32>;", "not supported yet");
  accepts("var<private> counter: i32 = 0; fn f() { counter += 1; }");
});

test("entry points", () => {
  accepts("@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i), 0, 0, 1); }");
  accepts("@fragment fn fs(@builtin(position) p: vec4f, @location(0) uv: vec2f) -> @location(0) vec4f { return vec4f(uv, p.z, 1); }");
  accepts("@fragment fn fs() { }");
  rejects("@vertex fn vs() -> vec4f { return vec4f(); }", "need @location or @builtin");
  rejects("@vertex fn vs() { }", "must return @builtin(position)");
  rejects("@vertex fn vs(@location(0) a: f32, @location(0) b: f32) -> @builtin(position) vec4f { return vec4f(); }", "duplicate @location");
  rejects("@vertex fn vs(@location(0) a: bool) -> @builtin(position) vec4f { return vec4f(); }", "numeric");
  rejects("@fragment fn fs(@builtin(vertex_index) i: u32) { }", "not valid as a fragment input");
  rejects("@vertex fn vs() -> @location(0) vec4f { return vec4f(); }", "must return @builtin(position)");
  rejects("fn helper() {} @fragment fn fs() { helper(); fs(); }", "cannot be called");
  rejects("@fragment fn fs(@location(0) a: u32) { }", "flat");
  accepts("@fragment fn fs(@location(0) @interpolate(flat) a: u32) { }");
  rejects("@compute @workgroup_size(1) fn cs() { }", "not supported yet");
});

test("stage restrictions: discard, derivatives, textureSample", () => {
  rejects("@vertex fn vs() -> @builtin(position) vec4f { discard; return vec4f(); }", "only valid in fragment");
  rejects("fn h(x: f32) -> f32 { return fwidth(x); } @vertex fn vs() -> @builtin(position) vec4f { return vec4f(h(1.0)); }", "only valid in fragment");
  accepts("fn h(x: f32) -> f32 { return fwidth(x); } @fragment fn fs() -> @location(0) vec4f { return vec4f(h(1.0)); }");
  rejects("@group(0) @binding(0) var t: texture_2d<f32>; @group(0) @binding(1) var s: sampler; @vertex fn vs() -> @builtin(position) vec4f { return textureSample(t, s, vec2f(0.0)); }", "only valid in fragment");
  accepts("@group(0) @binding(0) var t: texture_2d<f32>; @group(0) @binding(1) var s: sampler; @vertex fn vs() -> @builtin(position) vec4f { return textureSampleLevel(t, s, vec2f(0.0), 0.0); }");
});

test("texture builtins", () => {
  const head = "@group(0) @binding(0) var t: texture_2d<f32>; @group(0) @binding(1) var s: sampler; ";
  accepts(head + "@fragment fn fs() -> @location(0) vec4f { return textureSample(t, s, vec2f(0.5)); }");
  accepts(head + "@fragment fn fs() -> @location(0) vec4f { return textureLoad(t, vec2i(1, 2), 0); }");
  accepts(head + "@fragment fn fs() -> @location(0) vec4f { let d = textureDimensions(t); return vec4f(f32(d.x)); }");
  rejects(head + "@fragment fn fs() -> @location(0) vec4f { return textureSample(t, s, vec3f(0.5)); }", "coordinates must be");
  rejects(head + "@fragment fn fs() -> @location(0) vec4f { return textureSample(s, t, vec2f(0.5)); }", "expects a texture");
  rejects("@group(0) @binding(0) var t: texture_2d<f32>; @fragment fn fs() -> @location(0) vec4f { return textureSample(t, t, vec2f(0.5)); }", "sampler");
});

test("same binding in one entry point conflicts", () => {
  rejects(
    "struct A { a: vec4f }; @group(0) @binding(0) var<uniform> x: A; @group(0) @binding(0) var<uniform> y: A; @fragment fn fs() -> @location(0) vec4f { return x.a + y.a; }",
    "use the same @group(0) @binding(0)",
  );
});

test("comparison and logic", () => {
  accepts("fn f(a: f32, b: f32) -> bool { return a < b && b >= 1.0 || a == b; }");
  accepts("fn f(a: vec2f, b: vec2f) -> vec2<bool> { return a < b; }");
  rejects("fn f(a: f32, b: i32) -> bool { return a < b; }", "cannot apply '<'");
  rejects("fn f(a: bool, b: bool) -> bool { return a < b; }", "numeric");
  rejects("fn f(a: f32) -> bool { return a && true; }", "requires bool operands");
  accepts("fn f(a: u32) -> u32 { return (a << 2) | (a >> 1u) & 3u ^ 1u; }");
  rejects("fn f(a: u32) -> u32 { return a << 2.0; }", "u32 right operand");
});
