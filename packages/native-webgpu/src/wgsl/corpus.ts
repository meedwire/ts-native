// WGSL programs shared by the Bun tests and the native-parity test (which runs
// the translator compiled by ntsc and compares its output with Bun's).

export const SRC_LAYOUT = `
  struct Inner { a: vec3f, b: f32 };
  struct U {
    a: vec3f, b: f32,
    c: vec3f, d: vec2f,
    e: mat3x3f,
    f: array<vec4f, 2>,
    g: Inner,
    h: vec4f,
    i: mat2x2f,
    j: f32,
  };
  @group(0) @binding(0) var<uniform> u: U;
  @fragment fn fs() -> @location(0) vec4f {
    return vec4f(u.a + u.c, u.b) + u.f[1] + u.h + vec4f(u.g.a, u.g.b) + vec4f(u.e[1], u.d.x) + vec4f(u.i[0], u.j, u.d.y);
  }
`;

export const SRC_INTEGER = `
  @fragment fn fs(@location(0) @interpolate(flat) a: i32, @location(1) @interpolate(flat) b: u32) -> @location(0) vec4f {
    var x = a / 3 + a % 2;
    x = x / a;
    x /= 2;
    x %= 5;
    let y = b / 3u + b % 7u;
    let z = (b << 3u) | (b >> 1u);
    var w = 1u;
    w <<= 4u;
    let v = vec2<i32>(a, a) / vec2<i32>(2, 3);
    return vec4f(f32(x), f32(y), f32(z + w), f32(v.x));
  }
`;

export const SRC_FMOD = "@fragment fn fs(@location(0) a: f32, @location(1) v: vec3f) -> @location(0) vec4f { return vec4f(a % 2.0, v % 1.5 % vec3f(2.0)); }";

export const SRC_CONTROL = `
  @fragment fn fs(@location(0) @interpolate(flat) n: i32) -> @location(0) vec4f {
    var s = 0.0;
    for (var i = 0; i < n; i++) {
      if (i == 3) { continue; }
      if (i > 8) { break; }
      s += f32(i);
    }
    var k = 0;
    while (k < 4) { k += 1; if (k == 2) { continue; } s += 1.0; }
    switch n {
      case 0, 1: { s += 10.0; }
      case 2: { s += 20.0; }
      default: { s += 30.0; }
    }
    return vec4f(s);
  }
`;

export const SRC_ARRAYS = `
  const OFFSETS = array<vec2f, 3>(vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(-1.0, -1.0));
  const SCALE = 2.0;
  const COUNT = 3;
  @vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let p = OFFSETS[i % 3u] * SCALE;
    var m = mat2x2f(1.0, 0.0, 0.0, 1.0);
    m = m * mat2x2f(vec2f(0.5, 0.0), vec2f(0.0, 0.5));
    let q = m * p;
    var arr = array<f32, 4>(1.0, 2.0, 3.0, 4.0);
    arr[i] = f32(COUNT);
    var v = vec4f(q, arr[2], 1.0);
    v.z = arr[i];
    v = v.wzyx + v.xxyy;
    return v;
  }
`;

export const SRC_HELPERS = `
  struct U { tint: vec4f };
  @group(0) @binding(0) var<uniform> u: U;
  @group(0) @binding(1) var tex: texture_2d<f32>;
  @group(0) @binding(2) var smp: sampler;
  fn tinted(uv: vec2f) -> vec4f { return textureSample(tex, smp, uv) * u.tint; }
  fn twice(uv: vec2f) -> vec4f { return tinted(uv) + tinted(uv * 2.0); }
  @fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f { return twice(uv); }
`;

export const SRC_MRT = `
  struct FsOut {
    @location(0) color: vec4f,
    @location(1) id: vec4f,
    @builtin(frag_depth) depth: f32,
  };
  @fragment fn fs(@builtin(position) pos: vec4f, @builtin(front_facing) ff: bool, @location(0) @interpolate(flat) id: u32) -> FsOut {
    var o: FsOut;
    o.color = select(vec4f(0.0), vec4f(1.0), ff);
    o.id = vec4f(f32(id), pos.x, pos.y, 1.0);
    o.depth = pos.z;
    return o;
  }
`;

export const SRC_INTERP = `
  struct V {
    @builtin(position) p: vec4f,
    @location(0) a: vec2f,
    @location(1) @interpolate(linear) b: f32,
    @location(2) @interpolate(perspective, centroid) c: f32,
    @location(3) @interpolate(flat) d: u32,
  };
  @vertex fn vs() -> V { var v: V; return v; }
  @fragment fn fs(v: V) -> @location(0) vec4f { return vec4f(v.a, v.b, v.c + f32(v.d)); }
`;

export const SRC_BUILTINS = `
  @fragment fn fs(@location(0) v: vec3f, @location(1) w: vec3f, @location(2) s: f32, @location(3) @interpolate(flat) i: i32) -> @location(0) vec4f {
    var r = 0.0;
    r += abs(s) + floor(s) + ceil(s) + round(s) + trunc(s) + fract(s) + sqrt(abs(s)) + inverseSqrt(abs(s) + 1.0);
    r += sin(s) + cos(s) + tan(s) + asin(0.5) + acos(0.5) + atan(s) + atan2(s, 1.0) + sinh(s) + cosh(s) + tanh(s);
    r += exp(s) + exp2(s) + log(abs(s) + 1.0) + log2(abs(s) + 1.0) + pow(abs(s), 2.0) + sign(s) + saturate(s);
    r += min(s, 1.0) + max(s, 0.0) + clamp(s, 0.0, 1.0) + mix(0.0, 1.0, s) + step(0.5, s) + smoothstep(0.0, 1.0, s) + fma(s, 2.0, 1.0);
    r += length(v) + distance(v, w) + dot(v, w) + radians(s) + degrees(s);
    let n = normalize(v) + cross(v, w) + reflect(v, w) + mix(v, w, 0.5) + mix(v, w, vec3f(0.25));
    let b = all(v < w) || any(v > w);
    let k = select(0, 1, b) + abs(i) + min(i, 3) + max(i, -3) + clamp(i, -1, 1) + sign(i);
    let t = transpose(mat3x3f(1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0));
    return vec4f(n + t[1], r + f32(k) + fwidth(r) + dpdx(r) + dpdy(r));
  }
`;

export const SRC_TEXTURES = `
  @group(0) @binding(0) var t2: texture_2d<f32>;
  @group(0) @binding(1) var ta: texture_2d_array<f32>;
  @group(0) @binding(2) var t3: texture_3d<f32>;
  @group(0) @binding(3) var tc: texture_cube<f32>;
  @group(0) @binding(4) var td: texture_depth_2d;
  @group(0) @binding(5) var ti: texture_2d<u32>;
  @group(0) @binding(6) var s: sampler;
  @fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
    let a = textureSample(t2, s, uv);
    let b = textureSample(ta, s, uv, 1);
    let c = textureSample(t3, s, vec3f(uv, 0.5));
    let d = textureSample(tc, s, vec3f(uv, 0.5));
    let e = textureSample(td, s, uv);
    let f = textureSampleLevel(t2, s, uv, 0.0);
    let g = textureLoad(t2, vec2i(1, 2), 0);
    let h = textureLoad(ti, vec2u(1u, 2u), 0);
    let dims = textureDimensions(t2);
    let lv = textureNumLevels(t2);
    return a + b + c + d + vec4f(e) + f + g + vec4f(vec4u(h)) + vec4f(f32(dims.x), f32(dims.y), f32(lv), 0.0);
  }
`;

export const SRC_RESERVED = `
  fn kernel(device: f32, thread: f32) -> f32 { let min = device + thread; return min; }
  @fragment fn fs(@location(0) float: f32) -> @location(0) vec4f {
    let x = float;
    { let x = x + 1.0; let main = x; return vec4f(kernel(main, x)); }
  }
`;

export const SRC_PAIR = `
  struct Pair { @location(0) a: vec2f, @builtin(position) p: vec4f };
  @vertex fn vs() -> Pair { return Pair(vec2f(1.0, 2.0), vec4f(0.0, 0.0, 0.0, 1.0)); }
`;

export const SRC_FLOATS = `
  const A = 0.1;
  const B = 1e-7;
  const C = 16777217.0;
  const D = 3.0e38;
  const E = 0.3333333333;
  @fragment fn fs() -> @location(0) vec4f { return vec4f(A, B, C, D) + vec4f(E, 100.0, 1234.5, 0.0001); }
`;

export const ACCEPT_CORPUS: { name: string; source: string }[] = [
  { name: "layout", source: SRC_LAYOUT },
  { name: "integer", source: SRC_INTEGER },
  { name: "fmod", source: SRC_FMOD },
  { name: "control", source: SRC_CONTROL },
  { name: "arrays", source: SRC_ARRAYS },
  { name: "helpers", source: SRC_HELPERS },
  { name: "mrt", source: SRC_MRT },
  { name: "interp", source: SRC_INTERP },
  { name: "builtins", source: SRC_BUILTINS },
  { name: "textures", source: SRC_TEXTURES },
  { name: "reserved", source: SRC_RESERVED },
  { name: "pair", source: SRC_PAIR },
  { name: "floats", source: SRC_FLOATS },
];

// Mostly invalid programs; whatever the checker says about them (diagnostics, or
// MSL for the few that are valid) must be identical in Bun and in the
// ntsc-compiled translator. Tint's verdicts for them are in tint-verdicts.json.
export const REJECT_CORPUS: string[] = [
  "fn f(x: f32) -> f32 { return x * 2u; }",
  "fn f() { let x: i32 = 1.5; }",
  "fn f() { let x: u32 = -1; }",
  "fn f(v: vec2f) -> f32 { return v.z; }",
  "fn f(a: vec2f, b: vec3f) -> vec2f { return a + b; }",
  "fn g(a: f32) -> f32 { return g(a); }",
  "fn g(a: bool) -> f32 { if a { return 1.0; } }",
  "fn f() { let a = 1; a = 2; }",
  "fn f() { break; }",
  "fn f(x: f32) { if x { } }",
  "fn f() -> i32 { return y; }",
  "struct S { a: S }; fn f() {}",
  "fn f(a: i32) -> i32 { return sqrt(a); }",
  "struct U { a: vec4f }; @group(0) var<uniform> u: U;",
  "@group(0) @binding(0) var<uniform> u: f32;",
  "@group(0) @binding(0) var<uniform> u: vec4f; @group(0) @binding(0) var<uniform> w: vec4f; @fragment fn fs() -> @location(0) vec4f { return u + w; }",
  "@vertex fn vs() { }",
  "@fragment fn fs(@location(0) a: u32) { }",
  "@vertex fn vs() -> @builtin(position) vec4f { discard; return vec4f(); }",
  "fn f( { }",
  "fn f() { loop { } }",
  "fn f() { let x = 4294967296u; }",
];
