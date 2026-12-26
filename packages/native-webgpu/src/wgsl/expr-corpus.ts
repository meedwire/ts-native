// Expression corpus for the code generators. Every case is a fragment shader that
// computes one vec4f from a uniform block of fixed values; running it renders that
// vec4f into a 1x1 rgba32float target. The same programs serve three purposes:
//   - spirv-val (and spirv-cross -> MSL -> Metal) over the SPIR-V writer's output,
//   - golden values from the WGSL -> MSL -> Metal path (tools/expr-run.ts),
//   - the same run on the Vulkan backend, compared against those goldens.
// Inputs are uniforms so nothing folds at compile time.

export interface ExprCase {
  name: string;
  body: string;
}

// Uniform values the runner writes: f, g, i, u (4 x 16 bytes).
export const EXPR_UNIFORM_F: number[] = [1.5, -2.25, 0.5, 4.0];
export const EXPR_UNIFORM_G: number[] = [0.25, 8.0, -1.0, 2.0];
export const EXPR_UNIFORM_I: number[] = [7, -3, 0, 100];
export const EXPR_UNIFORM_U: number[] = [10, 3, 0, 4000000000];

export const EXPR_PRELUDE = `
struct Inp { f: vec4f, g: vec4f, i: vec4i, u: vec4u };
@group(0) @binding(0) var<uniform> inp: Inp;
var<private> counter: i32 = 3;
struct Pair { a: f32, b: vec2f };
struct Outer { p: Pair, k: i32 };
fn twice(x: f32) -> f32 { return x * 2.0; }
fn bump() -> i32 { counter = counter + 1; return counter; }
fn pick(v: vec4f, k: u32) -> f32 { return v[k]; }
fn early(x: f32) -> f32 {
  if (x > 1.0) { return 10.0; }
  var s = 0.0;
  for (var i = 0; i < 4; i++) { if (f32(i) > x) { return s; } s += 1.0; }
  return -1.0;
}
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(p[vi], 0.0, 1.0);
}
`;

export function exprSource(c: ExprCase): string {
  return EXPR_PRELUDE + "@fragment fn fs() -> @location(0) vec4f {\n" + c.body + "\n}\n";
}

function exprCase(name: string, body: string): ExprCase {
  const e: ExprCase = { name, body };
  return e;
}

export const EXPR_CASES: ExprCase[] = [
  exprCase("float-arith", "let a = inp.f; let b = inp.g; return a * b + a / b - a;"),
  exprCase("vec-scalar-mix", "return inp.f * 2.0 + 1.0 - inp.g / 4.0 + (3.0 - inp.f) * 0.5;"),
  exprCase("scalar-left-ops", "return vec4f(2.0 * inp.f.x, 1.0 - inp.f.y, 6.0 / inp.g.w, inp.f.w * inp.g.x);"),
  exprCase("float-rem", "return inp.f % inp.g + vec4f(inp.f.x % 0.75, 0.0, 0.0, 0.0);"),
  exprCase("negate", "return -inp.f + vec4f(-inp.g.x, -inp.g.y, 0.0, 0.0);"),
  exprCase("int-arith", "let a = inp.i; let r = a * a + a - vec4i(1, 2, 3, 4); return vec4f(r);"),
  exprCase("int-div-rem", "let d = vec4i(2, 0, 3, -7); return vec4f(inp.i / d) + vec4f(inp.i % d) * 1000.0;"),
  exprCase("int-div-min-overflow", "let m = bitcast<i32>(0x80000000u); let d = -1 + inp.i.z; return vec4f(f32(m / d), f32(m % d), f32(inp.i.x / inp.i.z), f32(inp.i.x % inp.i.z));"),
  exprCase("u32-arith", "let a = inp.u; let z = inp.u.z; let r = a / vec4u(3u, z, 5u, 7u) + a % vec4u(4u, z, 3u, 9u) + a * vec4u(2u, 3u, 5u, 3u); return vec4f(r);"),
  exprCase("u32-wrap", "let w = inp.u.w * 2u + inp.u.w; return vec4f(f32(w), f32(inp.u.z - 1u), f32(inp.u.w + inp.u.w), 0.0);"),
  exprCase("shifts", "let n33 = inp.u.y + 30u; let n1 = inp.u.y - 2u; let n31 = inp.u.y + 28u; let s = inp.i.y >> n1; let t = inp.i.x << n33; let v = inp.u >> vec4u(n1, n33, inp.u.z, n31); let l = inp.u.xy << vec2u(n1 + 3u, n33 + 2u); return vec4f(f32(s), f32(t), f32(v.w), f32(l.y)) + vec4f(f32(v.x), f32(v.y), f32(l.x), 0.0);"),
  exprCase("bit-ops", "let a = (inp.u.xy & vec2u(6u, 6u)) | vec2u(1u, 8u); let b = inp.u.xy ^ vec2u(255u, 15u); let n = ~inp.u.x; let m = inp.i.x & 3; let k = inp.i.y | 8; return vec4f(f32(a.x), f32(a.y), f32(b.x), f32(b.y)) + vec4f(f32(n & 255u), f32(m), f32(k), f32(inp.i.x ^ inp.i.y));"),
  exprCase("compare-float", "return select(vec4f(0.0), vec4f(1.0), inp.f > inp.g) + select(vec4f(0.0), vec4f(2.0), inp.f <= inp.g) + select(vec4f(0.0), vec4f(4.0), inp.f != inp.g) + select(vec4f(0.0), vec4f(8.0), inp.f == inp.f);"),
  exprCase("compare-int", "let a = inp.i; let b = vec4i(7, 0, 0, 101); let u = inp.u; return select(vec4f(0.0), vec4f(1.0), a < b) + select(vec4f(0.0), vec4f(2.0), a >= b) + select(vec4f(0.0), vec4f(4.0), u > vec4u(9u, 9u, 9u, 9u)) + select(vec4f(0.0), vec4f(8.0), u <= vec4u(10u, 3u, 0u, 4000000000u));"),
  exprCase("logic", "let t = inp.f.x > 1.0 && inp.i.y < 0; let u = inp.f.x > 9.0 || !t; let v = t == u; let w = t != u; return vec4f(select(0.0, 1.0, t), select(0.0, 1.0, u), select(0.0, 1.0, v), select(0.0, 1.0, w));"),
  exprCase("short-circuit-and", "var n = 0; if (inp.f.x > 100.0 && bump() > 0) { n = 1; } return vec4f(f32(n), f32(counter), 0.0, 0.0);"),
  exprCase("short-circuit-or", "var n = 0; if (inp.f.x > 100.0 || bump() > 0) { n = 1; } return vec4f(f32(n), f32(counter), 0.0, 0.0);"),
  exprCase("short-circuit-value", "let a = inp.f.x < 1.0 && bump() > 3; let b = inp.f.x > 1.0 && bump() > 3; return vec4f(select(0.0, 1.0, a), select(0.0, 1.0, b), f32(counter), 0.0);"),
  exprCase("convert-scalars", "return vec4f(f32(inp.i.y), f32(inp.u.w), f32(i32(inp.f.y)), f32(u32(inp.g.y)));"),
  exprCase("convert-bool", "return vec4f(f32(bool(inp.f.x)), f32(i32(inp.f.w > 3.0)), f32(u32(inp.i.z != 0)), select(0.0, 1.0, bool(inp.u.z)));"),
  exprCase("bitcast", "return vec4f(bitcast<f32>(inp.u.x), f32(bitcast<u32>(inp.f.x) >> 16u), f32(bitcast<i32>(inp.u.w)), f32(bitcast<u32>(inp.i.y)) * 0.5);"),
  exprCase("convert-vectors", "return vec4f(vec4i(inp.f)) + vec4f(vec4u(vec4i(1, 2, 3, 4))) + vec4f(inp.i);"),
  exprCase("vector-ctors", "return vec4f(inp.f.xy, inp.g.zw) + vec4f(inp.f.x) * 0.5 + vec4f(1.0, inp.f.yz, 0.0) + vec4f(vec3f(inp.g.xyz), 1.0);"),
  exprCase("swizzles", "let v = inp.f; return v.wzyx + vec4f(v.yx, v.xy) + vec4f(v.zzzz) * 0.25 + vec4f(v.xyz, v.w).bgra;"),
  exprCase("swizzle-assign", "var v = inp.f; v.x = 9.0; v.w += 1.0; v.y *= 2.0; v.z -= 0.25; return v;"),
  exprCase("matrix-mul", "let m = mat3x3f(inp.f.xyz, inp.g.xyz, vec3f(1.0, 0.0, 0.5)); let r = m * inp.f.xyz; let s = inp.g.xyz * m; let q = (m * m)[1]; return vec4f(r, q.x + s.y + q.z);"),
  exprCase("matrix-4x4", "let m = mat4x4f(inp.f, inp.g, vec4f(1.0, 0.0, 0.0, 0.0), vec4f(0.0, 0.0, 1.0, 1.0)); return m * inp.f + inp.g * m + (m * 2.0)[1] + (3.0 * m)[3];"),
  exprCase("matrix-add-transpose", "let m = mat2x2f(inp.f.xy, inp.g.xy); let n = transpose(m) + m - mat2x2f(1.0, 1.0, 1.0, 1.0); return vec4f(n[0], n[1]) + vec4f(m[1][0], m[0][1], 0.0, 0.0);"),
  exprCase("matrix-rect", "let m = mat2x3f(inp.f.xyz, inp.g.xyz); let v = m * inp.f.xy; let w = inp.f.xyz * m; return vec4f(v, w.x + w.y);"),
  exprCase("array-local", "var a = array<f32, 4>(inp.f.x, inp.f.y, inp.f.z, inp.f.w); a[2] = 7.0; let k = u32(inp.u.y); return vec4f(a[0], a[2], a[k], a[k + 10u]);"),
  exprCase("array-value-dynamic", "let a = array<i32, 3>(inp.i.x, inp.i.y, inp.i.w); let k = inp.i.x - 6; return vec4f(f32(a[k]), f32(a[k + 5]), f32(a[0]), f32(a[1 + k - 1]));"),
  exprCase("vector-dynamic-index", "var v = inp.f; let k = inp.u.y; v[k] = 11.0; return vec4f(pick(inp.g, k), v[1], v[k], inp.g[k + 7u]);"),
  exprCase("struct-local", "var o: Outer; o.p.a = inp.f.x; o.p.b = inp.g.xy; o.k = inp.i.x; var q = o; q.p.b.y += 1.0; q.k *= 2; return vec4f(o.p.a, q.p.b.y, f32(q.k), o.p.b.x);"),
  exprCase("struct-ctor", "let o = Outer(Pair(inp.f.x, inp.g.xy), inp.i.x); let p = o.p; return vec4f(p.a, p.b, f32(o.k));"),
  exprCase("uniform-member", "return inp.f + vec4f(inp.g.yx, inp.f.zw) + vec4f(f32(inp.i.x), f32(inp.u.y), inp.g[2], inp.f[3]);"),
  exprCase("compound-assign", "var a = inp.i.x; a += 3; a -= 1; a *= 4; a /= 3; a %= 7; var f = inp.f.x; f += 1.0; f *= 3.0; f /= 2.0; f -= 0.5; var u = inp.u.x; u <<= 2u; u |= 1u; u ^= 3u; u &= 255u; return vec4f(f32(a), f, f32(u), 0.0);"),
  exprCase("incdec", "var a = inp.i.x; a++; a++; a--; var u = inp.u.y; u++; return vec4f(f32(a), f32(u), 0.0, 0.0);"),
  exprCase("loop-for", "var s = 0.0; for (var i = 0; i < 10; i++) { if (i == 3) { continue; } if (i > 6) { break; } s += f32(i) * inp.f.x; } return vec4f(s, 0.0, 0.0, 0.0);"),
  exprCase("loop-while", "var k = 0; var s = 0.0; while (k < 6) { k += 1; if (k == 2) { continue; } s += f32(k); if (s > 12.0) { break; } } return vec4f(s, f32(k), 0.0, 0.0);"),
  exprCase("loop-nested", "var s = 0; for (var i = 0; i < 4; i++) { for (var j = 0; j < 4; j++) { if (j > i) { break; } if ((i + j) % 2 == 0) { continue; } s += i * 10 + j; } } return vec4f(f32(s), 0.0, 0.0, 0.0);"),
  exprCase("loop-no-cond", "var n = 0; for (var i = 0; ; i++) { n += i; if (n > 20) { break; } } return vec4f(f32(n), 0.0, 0.0, 0.0);"),
  exprCase("switch", "var s = 0.0; let n = inp.i.x; switch n { case 1, 2: { s = 1.0; } case 7: { s = 2.0; } default: { s = 3.0; } } let m = inp.u.y; switch m { case 3u: { s += 10.0; } case 4u: { s += 20.0; } default: { s += 30.0; } } return vec4f(s, 0.0, 0.0, 0.0);"),
  exprCase("switch-break-loop", "var s = 0; for (var i = 0; i < 5; i++) { switch i { case 1: { continue; } case 3: { break; } default: { s += 10; } } s += 1; } return vec4f(f32(s), 0.0, 0.0, 0.0);"),
  exprCase("early-return", "return vec4f(early(inp.f.x), early(inp.g.x), early(5.0), early(-1.0));"),
  exprCase("if-else-chain", "var r = 0.0; if (inp.f.x > 5.0) { r = 1.0; } else if (inp.f.x > 1.0) { r = 2.0; if (inp.g.x > 1.0) { r = 3.0; } else { r = 4.0; } } else { r = 5.0; } return vec4f(r, 0.0, 0.0, 0.0);"),
  exprCase("discard-not-taken", "if (inp.f.x > 100.0) { discard; } return vec4f(1.0, 2.0, 3.0, 4.0);"),
  exprCase("call-helpers", "return vec4f(twice(inp.f.x), twice(twice(inp.g.y)), pick(inp.f, 3u), twice(pick(inp.g, 1u)));"),
  exprCase("let-reuse", "let a = inp.f * 2.0; let b = a + inp.g; let c = b * a; return c - b + a;"),
  exprCase("builtins-rounding", "let v = inp.f * 1.37 - vec4f(0.5); return floor(v) + ceil(v) * 10.0 + round(v) * 100.0 + trunc(v) * 1000.0 + fract(v) * 10000.0;"),
  exprCase("builtins-abs-sign", "return abs(inp.f) + sign(inp.g) * 10.0 + vec4f(abs(inp.g.z), sign(inp.f.y), sign(0.0 * inp.f.x), 0.0);"),
  exprCase("builtins-minmax-clamp", "return min(inp.f, inp.g) + max(inp.f, inp.g) * 10.0 + clamp(inp.f, vec4f(-1.0), vec4f(2.0)) * 100.0 + vec4f(min(inp.f.x, 1.0), max(inp.g.w, 3.0), clamp(inp.g.y, 0.0, 5.0), saturate(inp.f.z + 0.75));"),
  exprCase("builtins-exp-log", "let v = abs(inp.g) + vec4f(0.5); return exp(v * 0.25) + log(v) * 10.0 + exp2(v * 0.25) * 100.0 + log2(v) * 1000.0;"),
  exprCase("builtins-pow-sqrt", "let v = abs(inp.f) + vec4f(0.5); return pow(v, vec4f(1.5, 2.0, 0.5, 3.0)) + sqrt(v) * 10.0 + inverseSqrt(v) * 100.0;"),
  exprCase("builtins-trig", "let v = inp.f * 0.3; return sin(v) + cos(v) * 10.0 + tan(v) * 100.0 + atan(v) * 1000.0 + atan2(v, abs(inp.g) + vec4f(1.0)) * 10000.0;"),
  exprCase("builtins-inverse-trig", "let v = inp.f * 0.2; return asin(v) + acos(v) * 10.0 + degrees(v) * 100.0 + radians(inp.g) * 1000.0;"),
  exprCase("builtins-hyperbolic", "let v = inp.f * 0.3; return sinh(v) + cosh(v) * 10.0 + tanh(v) * 100.0 + asinh(v) * 1000.0 + acosh(abs(v) + vec4f(1.0)) * 10000.0 + atanh(v * 0.5) * 100000.0;"),
  exprCase("builtins-mix-step", "return mix(inp.f, inp.g, 0.25) + mix(inp.f, inp.g, vec4f(0.0, 0.5, 1.0, 2.0)) * 10.0 + step(inp.f, inp.g) * 100.0 + smoothstep(vec4f(-3.0), vec4f(5.0), inp.f) * 1000.0 + vec4f(mix(inp.f.x, inp.g.x, 0.5), step(1.0, inp.f.x), smoothstep(0.0, 4.0, inp.f.w), fma(inp.f.x, inp.f.y, inp.g.x));"),
  exprCase("builtins-vector-geometry", "let a = inp.f.xyz; let b = inp.g.xyz; return vec4f(length(a), distance(a, b), dot(a, b), length(inp.f.w)) + vec4f(normalize(a), 0.0) * 10.0 + vec4f(cross(a, b), 0.0) * 100.0 + vec4f(reflect(a, normalize(b)), 0.0) * 1000.0 + vec4f(dot(inp.f.xy, inp.g.xy), length(inp.f.xy), distance(inp.f.xy, inp.g.xy), 0.0);"),
  exprCase("builtins-fma", "return fma(inp.f, inp.g, vec4f(1.0)) + vec4f(fma(inp.f.x, 2.0, 1.0), 0.0, 0.0, 0.0);"),
  exprCase("builtins-int", "let a = inp.i; let u = inp.u; return vec4f(abs(a)) + vec4f(sign(a)) * 1000.0 + vec4f(min(a, vec4i(3))) * 10.0 + vec4f(max(a, vec4i(-1))) * 100.0 + vec4f(clamp(a, vec4i(-2), vec4i(50))) * 10000.0 + vec4f(vec4u(min(u, vec4u(5u))) + max(u, vec4u(5u)) + clamp(u, vec4u(1u), vec4u(9u)) + abs(u));"),
  exprCase("builtins-int-dot-select", "let a = vec3i(inp.i.x, inp.i.y, 2); let b = vec3i(3, 4, inp.i.w); return vec4f(f32(dot(a, b)), f32(select(1, 2, a.x > 0)), f32(select(vec2i(1, 2), vec2i(3, 4), vec2<bool>(true, false)).y), f32(dot(vec2u(inp.u.x, 2u), vec2u(3u, inp.u.y))));"),
  exprCase("builtins-all-any-select", "let p = inp.f > vec4f(1.0); let q = inp.g > vec4f(100.0); return vec4f(f32(all(p)), f32(any(p)), f32(any(q)), f32(all(vec2<bool>(true, p.x)))) + select(vec4f(0.0), vec4f(5.0), p) + vec4f(select(1.0, 2.0, any(q)), select(1.0, 2.0, all(p.xy)), 0.0, 0.0);"),
  exprCase("abstract-consts", "const K = 2.5; const N = 3; var a = array<f32, N>(K, K * 2, 7.0); return vec4f(a[0], a[1], a[2], f32(N) * K) + inp.f * K;"),
];

export interface StaticCase {
  name: string;
  source: string;
}

function staticCase(name: string, source: string): StaticCase {
  const e: StaticCase = { name, source };
  return e;
}

// Programs that exercise parts the 1x1 runner cannot (textures, derivatives, stage IO
// shapes): validated by spirv-val only.
export const EXPR_STATIC: StaticCase[] = [
  staticCase(
    "textures-2d",
    `@group(0) @binding(0) var t: texture_2d<f32>; @group(0) @binding(1) var s: sampler;
     @fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
       return textureSample(t, s, uv) + textureSampleLevel(t, s, uv, 1.0) + textureLoad(t, vec2i(1, 2), 0) + vec4f(vec2f(textureDimensions(t)), f32(textureNumLevels(t)), 0.0) + vec4f(vec2f(textureDimensions(t, 1)), 0.0, 0.0);
     }`,
  ),
  staticCase(
    "textures-array",
    `@group(0) @binding(0) var t: texture_2d_array<f32>; @group(0) @binding(1) var s: sampler;
     @fragment fn fs(@location(0) uv: vec2f, @location(1) @interpolate(flat) layer: u32) -> @location(0) vec4f {
       return textureSample(t, s, uv, layer) + textureSampleLevel(t, s, uv, i32(layer), 0.0) + textureLoad(t, vec2u(1u, 2u), layer, 0);
     }`,
  ),
  staticCase(
    "textures-3d-cube",
    `@group(0) @binding(0) var t: texture_3d<f32>; @group(0) @binding(1) var c: texture_cube<f32>; @group(0) @binding(2) var s: sampler;
     @fragment fn fs(@location(0) p: vec3f) -> @location(0) vec4f {
       return textureSample(t, s, p) + textureSampleLevel(c, s, p, 0.0) + textureLoad(t, vec3i(1, 2, 3), 0) + vec4f(vec3f(textureDimensions(t)), 0.0);
     }`,
  ),
  staticCase(
    "textures-1d-int",
    `@group(0) @binding(0) var t: texture_1d<f32>; @group(0) @binding(1) var ti: texture_2d<u32>; @group(0) @binding(2) var s: sampler;
     @fragment fn fs(@location(0) x: f32) -> @location(0) vec4f {
       return textureSample(t, s, x) + vec4f(textureLoad(ti, vec2i(0, 0), 0)) + vec4f(f32(textureDimensions(t)), 0.0, 0.0, 0.0);
     }`,
  ),
  staticCase(
    "derivatives",
    `@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
       return vec4f(dpdx(uv), dpdy(uv)) + vec4f(fwidth(uv.x), dpdxCoarse(uv.x), dpdyFine(uv.y), fwidthFine(uv.x)) + vec4f(dpdyCoarse(uv.x), dpdxFine(uv.y), fwidthCoarse(uv.y), 0.0);
     }`,
  ),
  staticCase(
    "stage-io",
    `struct VsIn { @location(0) pos: vec2f, @location(1) uv: vec2f, @location(2) tint: vec4f, @location(3) id: u32, @builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32 };
     struct VsOut { @builtin(position) position: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(linear, centroid) tint: vec4f, @location(2) @interpolate(flat) id: u32 };
     @vertex fn vs(in: VsIn) -> VsOut {
       var o: VsOut;
       o.position = vec4f(in.pos, f32(in.vi + in.ii), 1.0);
       o.uv = in.uv; o.tint = in.tint; o.id = in.id;
       return o;
     }
     struct FsIn { @builtin(position) frag: vec4f, @builtin(front_facing) front: bool, @location(0) uv: vec2f, @location(1) @interpolate(linear, centroid) tint: vec4f, @location(2) @interpolate(flat) id: u32 };
     @fragment fn fs(in: FsIn) -> @location(0) vec4f {
       if (!in.front) { discard; }
       return in.tint * f32(in.id) + vec4f(in.uv, in.frag.xy);
     }`,
  ),
  staticCase(
    "uniform-wrappers",
    `@group(0) @binding(0) var<uniform> scalar: f32; @group(0) @binding(1) var<uniform> vec: vec4f; @group(1) @binding(0) var<uniform> arr: array<vec4f, 3>;
     @fragment fn fs() -> @location(0) vec4f { return vec + vec4f(scalar) + arr[2] + arr[1]; }`,
  ),
  staticCase(
    "uniform-matrix-struct",
    `struct U { m: mat4x4f, v: vec3f, s: f32, a: array<vec4f, 2>, n: mat3x3f };
     @group(0) @binding(0) var<uniform> u: U;
     @fragment fn fs() -> @location(0) vec4f { return u.m * vec4f(u.v, u.s) + u.a[1] + vec4f(u.n[1], 0.0); }`,
  ),
  staticCase(
    "private-state",
    `var<private> acc: vec4f = vec4f(1.0, 2.0, 3.0, 4.0); var<private> n: u32;
     fn add(v: vec4f) { acc += v; n += 1u; }
     @fragment fn fs(@location(0) v: vec4f) -> @location(0) vec4f { add(v); add(v * 2.0); return acc + vec4f(f32(n)); }`,
  ),
  staticCase(
    "multiple-targets",
    `struct Out { @location(0) a: vec4f, @location(1) b: vec4<i32>, @location(2) c: vec2<u32>, @builtin(frag_depth) d: f32, @builtin(sample_mask) m: u32 };
     @fragment fn fs(@builtin(sample_index) si: u32, @builtin(sample_mask) mask: u32) -> Out { return Out(vec4f(1.0), vec4<i32>(1, 2, 3, 4), vec2<u32>(si, mask), 0.5, 1u); }`,
  ),
  staticCase(
    "constants-and-lets",
    `const A = vec2f(1.0, 2.0); const B: array<f32, 3> = array<f32, 3>(1.0, 2.0, 3.0); const C = 4u;
     @fragment fn fs(@location(0) x: f32) -> @location(0) vec4f { let i = u32(x) % C; return vec4f(A, B[i], f32(C)); }`,
  ),
];
