// HLSL (Shader Model 5.1, Direct3D 12) writer. Consumes the same checked module the MSL and SPIR-V writers do
// and trusts it.
//
// One entry point per source, like the SPIR-V writer: WebGPU builds each pipeline stage from one entry point,
// so the source holds that entry point, the functions it reaches and the globals it uses, and is compiled
// with `D3DCompile(source, entry, "vs_5_1" | "ps_5_1")`. The WGSL entry function becomes an ordinary function
// (`ntwg_fn_<name>`) and a generated wrapper named `<name>` carries the semantics: it reads the stage inputs,
// calls the function and writes the stage outputs. Stage IO, resources and conventions:
//
// - Vertex inputs, vertex outputs and pixel inputs are `TEXCOORD<location>` (the D3D12 input layout names its
//   elements "TEXCOORD" with SemanticIndex = location); pixel outputs are `SV_Target<location>`. Builtins:
//   position SV_Position, vertex_index SV_VertexID, instance_index SV_InstanceID, front_facing SV_IsFrontFace,
//   sample_index SV_SampleIndex, sample_mask SV_Coverage, frag_depth SV_Depth. The members of the stage-out
//   (and stage-in) structs are ordered by location, builtins last, so the vertex outputs and the pixel inputs
//   line up register by register.
// - Resources keep their WGSL address: `register(b|t|s<binding>, space<group>)`, so the root signature of a
//   pipeline layout is the bind group layout itself. `options.bindings` overrides the register numbers.
// - Y and depth: Direct3D has the WebGPU conventions (NDC y up, framebuffer origin top-left, z in 0..1,
//   SV_Position.w = 1/w, texture origin top-left), the same as Metal; nothing is flipped here.
// - Matrices: WGSL `matCxR` is `floatCxR` here, so a WGSL column is an HLSL row: constructors and `m[i]` read
//   the same, and `*` between matrices and vectors is `mul(b, a)`. In uniform buffers they are `row_major`
//   (one register per WGSL column); a matrix with two rows has a column stride of 8 bytes and is stored as
//   one `float2` per column.
// - Uniform structs keep the exact WGSL byte layout: HLSL packs a constant buffer by its own rules (16-byte
//   registers, no straddling), so explicit scalar padding is inserted up to every WGSL offset, and the writer
//   refuses what the packing cannot reach (the same role `static_assert` plays in the MSL writer).
//
// Semantics the target does not give for free are emitted as small helpers on demand: integer division and
// remainder by zero and MIN/-1, shift-count masking, clamped dynamic indexing, `select` on vectors,
// `textureDimensions`, the inverse hyperbolics.
//
// Not supported (reported as diagnostics): compute, f16, storage buffers and textures, runtime-sized arrays,
// array constructors outside a declaration initializer, arrays as return values, `&&`/`||` whose right operand
// calls a function (HLSL does not short-circuit).
import type { Diagnostic } from "./diagnostic.ts";
import type { CheckedModule } from "./check.ts";
import { astLit } from "./ast.ts";
import type { Attr, CallExpr, ConstDecl, Expr, FnDecl, GlobalVarDecl, Stmt, Sym } from "./ast.ts";
import type { BindingSlot, EntryPointInfo, IoInfo, ResourceInfo } from "./reflect.ts";
import { formatF32 } from "./f32.ts";
import { arrayStride, roundUp, scalarKindOf, scalarType, wgslSizeOf, TY_VOID } from "./types.ts";
import type { ScalarKind, StructType, TextureType, Type } from "./types.ts";

export interface HlslOptions {
  bindings?: BindingSlot[];
}

export interface HlslResult {
  ok: boolean;
  code: string;
  // "vs_5_1" or "ps_5_1" (the profile D3DCompile takes), "" when the writer refused the module.
  profile: string;
  entryPoint: EntryPointInfo | null;
  diagnostics: Diagnostic[];
}

const HLSL_RESERVED: string[] = [
  // keywords and types
  "AppendStructuredBuffer", "asm", "asm_fragment", "BlendState", "bool", "break", "Buffer", "ByteAddressBuffer", "case",
  "cbuffer", "centroid", "class", "column_major", "compile", "const", "continue", "ConsumeStructuredBuffer", "default",
  "DepthStencilState", "discard", "do", "double", "dword", "else", "export", "extern", "false", "float", "for", "fxgroup",
  "groupshared", "half", "if", "in", "inline", "inout", "int", "interface", "line", "lineadj", "linear", "matrix",
  "min10float", "min12int", "min16float", "min16int", "min16uint", "namespace", "nointerpolation", "noperspective",
  "NULL", "out", "packoffset", "pass", "point", "precise", "RasterizerState", "register", "return", "row_major",
  "sample", "sampler", "SamplerState", "SamplerComparisonState", "shared", "snorm", "static", "string", "struct",
  "StructuredBuffer", "switch", "tbuffer", "technique", "texture", "Texture1D", "Texture2D", "Texture3D", "TextureCube",
  "Texture2DMS", "Texture1DArray", "Texture2DArray", "TextureCubeArray", "triangle", "triangleadj", "true", "typedef",
  "uint", "uniform", "unorm", "unsigned", "vector", "void", "volatile", "while", "ConstantBuffer", "main",
  // reserved by the compiler although the language does not use them
  "auto", "catch", "char", "const_cast", "delete", "dynamic_cast", "enum", "explicit", "friend", "goto", "long",
  "mutable", "new", "operator", "private", "protected", "public", "reinterpret_cast", "short", "signed", "sizeof",
  "static_cast", "template", "this", "throw", "try", "typename", "union", "using", "virtual",
  // intrinsics a local must not shadow
  "abs", "acos", "all", "any", "asdouble", "asfloat", "asin", "asint", "asuint", "atan", "atan2", "ceil", "clamp", "clip",
  "cos", "cosh", "countbits", "cross", "ddx", "ddy", "degrees", "determinant", "distance", "dot", "exp", "exp2",
  "faceforward", "firstbithigh", "firstbitlow", "floor", "fmod", "frac", "frexp", "fwidth", "isfinite", "isinf", "isnan",
  "ldexp", "length", "lerp", "lit", "log", "log10", "log2", "mad", "max", "min", "modf", "mul", "normalize", "pow",
  "radians", "rcp", "reflect", "refract", "reversebits", "round", "rsqrt", "saturate", "sign", "sin", "sincos", "sinh",
  "smoothstep", "sqrt", "step", "tan", "tanh", "transpose", "trunc",
];

// The words of effect files. D3DCompile takes them in any mix of cases: a struct called `Pass` is a syntax error.
const HLSL_EFFECT_WORDS: string[] = [
  "asm", "computeshader", "decl", "domainshader", "geometryshader", "hullshader", "pass", "pixelshader", "technique", "technique10", "technique11",
  "vertexshader",
];

function hlslSafe(name: string): string {
  if (HLSL_RESERVED.indexOf(name) >= 0 || HLSL_EFFECT_WORDS.indexOf(name.toLowerCase()) >= 0 || name.slice(0, 4) === "ntwg" || name.charAt(name.length - 1) === "_" || name.indexOf("__") >= 0) {
    return name + "_";
  }
  return name;
}

interface HlslW {
  checked: CheckedModule;
  entry: FnDecl;
  diags: Diagnostic[];
  slots: BindingSlot[];
  // structs referenced by the generated code, in first-use order
  structs: StructType[];
  hostStructs: StructType[];
  helperNames: string[];
  helperSources: string[];
  constNames: string[];
  constLines: string[];
  lines: string[];
  fn: FnDecl | null;
  scratch: number;
  f16Reported: boolean;
  // enclosing loops and switches of the statement being written
  ctx: HlslCtx[];
}

interface HlslCtx {
  loop: boolean;
  flag: string;
  used: boolean;
}

function hlslFail(w: HlslW, pos: { line: number; col: number }, message: string): void {
  w.diags.push({ severity: "error", message, line: pos.line, col: pos.col });
}

const HLSL_NOWHERE = { line: 1, col: 1 };

function hlslTy(e: Expr): Type {
  const t = e.ty;
  if (t === null) return TY_VOID;
  return t;
}

const HLSL_NO_EXPR: Expr = astLit(HLSL_NOWHERE, "int", 0, "");

function hlslArgExpr(args: Expr[], i: number): Expr {
  const v = args[i];
  return v === undefined ? HLSL_NO_EXPR : v;
}

function hlslText(a: string[], i: number): string {
  const v = a[i];
  return v === undefined ? "" : v;
}

// ---- types --------------------------------------------------------------------------------

function hlslScalarName(w: HlslW, s: ScalarKind): string {
  if (s === "bool") return "bool";
  if (s === "i32" || s === "ai") return "int";
  if (s === "u32") return "uint";
  if (s === "f16" && !w.f16Reported) {
    w.f16Reported = true;
    hlslFail(w, HLSL_NOWHERE, "f16 is not supported by the HLSL writer");
  }
  return "float";
}

function hlslTextureName(w: HlslW, t: TextureType): string {
  if (t.storageFormat !== "") {
    hlslFail(w, HLSL_NOWHERE, "storage textures are not supported by the HLSL writer");
  }
  const elem = t.depth ? "float" : hlslScalarName(w, t.sampled) + "4";
  let base: string;
  if (t.dim === "1d") base = "Texture1D";
  else if (t.dim === "2d") base = t.multisampled ? "Texture2DMS" : "Texture2D";
  else if (t.dim === "2d_array") base = "Texture2DArray";
  else if (t.dim === "3d") base = "Texture3D";
  else if (t.dim === "cube") base = "TextureCube";
  else base = "TextureCubeArray";
  return base + "<" + elem + ">";
}

function hlslTypeText(w: HlslW, t: Type): string {
  if (t.kind === "scalar") return hlslScalarName(w, t.scalar);
  if (t.kind === "vector") return hlslScalarName(w, t.scalar) + t.size;
  if (t.kind === "matrix") return hlslScalarName(w, t.scalar) + t.cols + "x" + t.rows;
  if (t.kind === "array") return hlslTypeText(w, t.elem);
  if (t.kind === "struct") {
    if (w.structs.indexOf(t) < 0) w.structs.push(t);
    return hlslSafe(t.name);
  }
  if (t.kind === "texture") return hlslTextureName(w, t);
  if (t.kind === "sampler") return t.comparison ? "SamplerComparisonState" : "SamplerState";
  return "void";
}

// `T name[N][M]`: arrays declare through the name.
function hlslDecl(w: HlslW, t: Type, name: string): string {
  let dims = "";
  let cur = t;
  while (cur.kind === "array") {
    if (cur.count === 0) hlslFail(w, HLSL_NOWHERE, "runtime-sized arrays are not supported by the HLSL writer");
    dims += "[" + cur.count + "]";
    cur = cur.elem;
  }
  return hlslTypeText(w, cur) + " " + name + dims;
}

function hlslArrayCast(w: HlslW, t: Type): string {
  let dims = "";
  let cur = t;
  while (cur.kind === "array") {
    dims += "[" + cur.count + "]";
    cur = cur.elem;
  }
  return hlslTypeText(w, cur) + dims;
}

// ---- literals -------------------------------------------------------------------------------

function hlslLiteral(value: number, s: ScalarKind): string {
  if (s === "bool") return value !== 0 ? "true" : "false";
  if (s === "f32" || s === "af" || s === "f16") return formatF32(value);
  if (s === "u32") return String(value) + "u";
  if (value === -2147483648) return "(-2147483647 - 1)";
  return value < 0 ? "(" + String(value) + ")" : String(value);
}

function hlslZero(w: HlslW, t: Type): string {
  if (t.kind === "scalar") return hlslLiteral(0, t.scalar);
  if (t.kind === "array") return "((" + hlslArrayCast(w, t) + ")0)";
  return "((" + hlslTypeText(w, t) + ")0)";
}

// ---- helpers emitted on demand ----------------------------------------------------------------

function hlslNeed(w: HlslW, name: string, source: string): void {
  if (w.helperNames.indexOf(name) < 0) {
    w.helperNames.push(name);
    w.helperSources.push(source);
  }
}

function hlslIsInt(t: Type): boolean {
  const s = scalarKindOf(t);
  return s === "i32" || s === "u32" || s === "ai";
}

function hlslIsFloat(t: Type): boolean {
  const s = scalarKindOf(t);
  return s === "f32" || s === "af" || s === "f16";
}

// Widens a scalar operand to the vector type `t`.
function hlslSplat(w: HlslW, t: Type, operand: string, operandTy: Type): string {
  if (t.kind === "vector" && operandTy.kind === "scalar") return "((" + hlslTypeText(w, t) + ")(" + operand + "))";
  return operand;
}

// ---- uniform buffer layout ----------------------------------------------------------------------
//
// The constant buffer packing of HLSL: 16-byte registers; a scalar or vector never straddles a register
// boundary; matrices, arrays and structs start on a register; the elements of an array are one register
// apart at least.

interface HlslPlace {
  member: string;
  ty: Type;
  // scalar paddings inserted before the member
  pads: number;
  // a matrix with two rows, stored as one vec2 per column
  flat: boolean;
  // WGSL offset (of the first column for a flat matrix)
  offset: number;
}

interface HlslLayout {
  places: HlslPlace[];
  // bytes the HLSL packing uses (the last register is not rounded)
  extent: number;
  error: string;
}

function hlslIsFlatMatrix(t: Type): boolean {
  return t.kind === "matrix" && t.rows === 2;
}

// Where a member of type `t` lands when the running offset is `off`.
function hlslNatural(t: Type, off: number): number {
  if (t.kind === "scalar" || t.kind === "vector") {
    const size = t.kind === "scalar" ? 4 : t.size * 4;
    if ((off % 16) + size > 16) return roundUp(16, off);
    return off;
  }
  return roundUp(16, off);
}

function hlslExtentOf(t: Type): number {
  if (t.kind === "scalar") return 4;
  if (t.kind === "vector") return t.size * 4;
  if (t.kind === "matrix") return (t.cols - 1) * 16 + t.rows * 4;
  if (t.kind === "array") {
    const e = hlslExtentOf(t.elem);
    return (t.count - 1) * roundUp(16, e) + e;
  }
  if (t.kind === "struct") return hlslLayout(t).extent;
  return 0;
}

// The error text when `t` cannot be placed in a constant buffer at the WGSL layout, or "".
function hlslCheckType(t: Type): string {
  if (t.kind === "scalar") return t.scalar === "f16" ? "f16 is not supported" : "";
  if (t.kind === "vector") return t.scalar === "f16" ? "f16 is not supported" : "";
  if (t.kind === "matrix") return t.scalar === "f16" ? "f16 is not supported" : "";
  if (t.kind === "array") {
    if (t.count === 0) return "runtime-sized arrays are not supported";
    if (hlslIsFlatMatrix(t.elem)) return "arrays of matrices with two rows are not supported (column stride of 8 bytes)";
    const stride = arrayStride(t);
    const mine = roundUp(16, hlslExtentOf(t.elem));
    if (stride !== mine) return "array stride of " + stride + " bytes cannot be reached (HLSL constant buffer arrays have a stride of " + mine + ")";
    return hlslCheckType(t.elem);
  }
  if (t.kind === "struct") return hlslLayout(t).error;
  return "";
}

function hlslLayout(st: StructType): HlslLayout {
  const places: HlslPlace[] = [];
  let off = 0;
  let error = "";
  for (let i = 0; i < st.members.length; i++) {
    const m = st.members[i];
    if (m === undefined) continue;
    const bad = hlslCheckType(m.ty);
    if (bad !== "" && error === "") error = "member '" + m.name + "' of '" + st.name + "': " + bad;
    if (hlslIsFlatMatrix(m.ty) && m.ty.kind === "matrix") {
      // one float2 per column, at the WGSL column offsets
      let flatPads = 0;
      for (let c = 0; c < m.ty.cols; c++) {
        const want = m.offset + c * 8;
        while (hlslNatural(vecOf2(), off) < want) {
          off += 4;
          flatPads++;
        }
        const at = hlslNatural(vecOf2(), off);
        if (at > want && error === "") error = "member '" + m.name + "' of '" + st.name + "' needs offset " + want + " but HLSL packing gives " + at;
        off = at + 8;
      }
      places.push({ member: m.name, ty: m.ty, pads: flatPads, flat: true, offset: m.offset });
      continue;
    }
    let pads = 0;
    while (hlslNatural(m.ty, off) < m.offset) {
      off += 4;
      pads++;
    }
    const at = hlslNatural(m.ty, off);
    if (at > m.offset && error === "") error = "member '" + m.name + "' of '" + st.name + "' needs offset " + m.offset + " but HLSL packing gives " + at;
    off = at + hlslExtentOf(m.ty);
    // measured with D3DReflect: a member after a struct packs right behind the struct's last used byte (a struct of one
    // vec3 ends at 12, and the next float lands at 12, not 16): the padding comes from the WGSL offset, not a round-up
    places.push({ member: m.name, ty: m.ty, pads, flat: false, offset: m.offset });
  }
  return { places, extent: off, error };
}

function vecOf2(): Type {
  const t: Type = { kind: "vector", size: 2, scalar: "f32" };
  return t;
}

function hlslIsHostStruct(w: HlslW, t: Type): boolean {
  if (t.kind !== "struct") return false;
  for (let i = 0; i < w.hostStructs.length; i++) {
    if (w.hostStructs[i]?.name === t.name) return true;
  }
  return false;
}

function hlslCollectHost(t: Type, out: StructType[]): void {
  if (t.kind === "struct") {
    for (let i = 0; i < t.members.length; i++) {
      const m = t.members[i];
      if (m !== undefined) hlslCollectHost(m.ty, out);
    }
    if (out.indexOf(t) < 0) out.push(t);
  } else if (t.kind === "array") {
    hlslCollectHost(t.elem, out);
  }
}

function hlslStructDecl(w: HlslW, st: StructType, out: string[]): void {
  const name = hlslSafe(st.name);
  out.push("struct " + name + " {");
  if (!hlslIsHostStruct(w, st)) {
    for (let i = 0; i < st.members.length; i++) {
      const m = st.members[i];
      if (m !== undefined) out.push("  " + hlslDecl(w, m.ty, hlslSafe(m.name)) + ";");
    }
    out.push("};");
    return;
  }
  const lay = hlslLayout(st);
  if (lay.error !== "") hlslFail(w, HLSL_NOWHERE, "uniform struct '" + st.name + "' cannot be laid out in HLSL: " + lay.error);
  let pad = 0;
  for (let i = 0; i < lay.places.length; i++) {
    const p = lay.places[i];
    if (p === undefined) continue;
    for (let k = 0; k < p.pads; k++) {
      out.push("  float ntwg_pad" + pad + ";");
      pad++;
    }
    const mname = hlslSafe(p.member);
    if (p.flat && p.ty.kind === "matrix") {
      for (let c = 0; c < p.ty.cols; c++) out.push("  float2 " + mname + "_c" + c + ";");
    } else if (p.ty.kind === "matrix") {
      out.push("  row_major " + hlslTypeText(w, p.ty) + " " + mname + ";");
    } else {
      out.push("  " + hlslDecl(w, p.ty, mname) + ";");
    }
  }
  out.push("};");
}

// ---- expressions ----------------------------------------------------------------------------------

function hlslHasUserCall(e: Expr): boolean {
  switch (e.kind) {
    case "Call": {
      if (e.callKind === "user") return true;
      for (let i = 0; i < e.args.length; i++) {
        if (hlslHasUserCall(hlslArgExpr(e.args, i))) return true;
      }
      return false;
    }
    case "Unary": return hlslHasUserCall(e.operand);
    case "Binary": return hlslHasUserCall(e.left) || hlslHasUserCall(e.right);
    case "Member": return hlslHasUserCall(e.object);
    case "Index": return hlslHasUserCall(e.object) || hlslHasUserCall(e.index);
    default: return false;
  }
}

function hlslExpr(w: HlslW, e: Expr, lvalue: boolean): string {
  const ty = hlslTy(e);
  if (e.constValue !== undefined && ty.kind === "scalar") return hlslLiteral(e.constValue, ty.scalar);
  switch (e.kind) {
    case "Lit":
      return hlslLiteral(e.value, ty.kind === "scalar" ? ty.scalar : "f32");
    case "Ident":
      return hlslIdent(w, e.name, e.sym);
    case "Unary":
      return "(" + e.op + hlslExpr(w, e.operand, false) + ")";
    case "Binary":
      return hlslBinary(w, e);
    case "Member":
      return hlslMember(w, e, lvalue);
    case "Index":
      return hlslIndex(w, e, lvalue);
    case "Call":
      return hlslCall(w, e);
  }
}

function hlslIdent(w: HlslW, name: string, s: Sym | null): string {
  if (s === null) return hlslSafe(name);
  if (s.kind === "local" || s.kind === "param") return hlslSafe(s.mangled);
  if (s.kind === "global") return hlslSafe(s.decl.mangled);
  if (s.kind === "const") {
    hlslUseConst(w, s.decl);
    return hlslSafe(s.decl.name);
  }
  return hlslSafe(name);
}

function hlslUseConst(w: HlslW, c: ConstDecl): void {
  if (w.constNames.indexOf(c.name) >= 0) return;
  w.constNames.push(c.name);
  const ty = c.ty;
  if (ty === null) return;
  if (ty.kind === "scalar" && (ty.scalar === "ai" || ty.scalar === "af")) return;
  const init = hlslInit(w, c.init);
  w.constLines.push("static const " + hlslDecl(w, ty, hlslSafe(c.name)) + " = " + init + ";");
}

// The text of an initializer: an array constructor is an initializer list there.
function hlslInit(w: HlslW, e: Expr): string {
  if (e.kind === "Call" && e.callKind === "array" && e.args.length > 0) {
    const parts: string[] = [];
    for (let i = 0; i < e.args.length; i++) parts.push(hlslInit(w, hlslArgExpr(e.args, i)));
    return "{ " + parts.join(", ") + " }";
  }
  return hlslExpr(w, e, false);
}

function hlslIsFlatMember(w: HlslW, e: Extract<Expr, { kind: "Member" }>): boolean {
  const t = e.ty;
  return e.swizzle.length === 0 && t !== null && hlslIsFlatMatrix(t) && hlslIsHostStruct(w, hlslTy(e.object));
}

function hlslMember(w: HlslW, e: Extract<Expr, { kind: "Member" }>, lvalue: boolean): string {
  const obj = hlslExpr(w, e.object, lvalue);
  if (e.swizzle.length > 0) {
    let names = "";
    for (let i = 0; i < e.swizzle.length; i++) names += "xyzw".charAt(e.swizzle[i] ?? 0);
    return obj + "." + names;
  }
  const base = obj + "." + hlslSafe(e.member);
  if (hlslIsFlatMember(w, e)) {
    const t = hlslTy(e);
    if (lvalue) hlslFail(w, e.pos, "a matrix with two rows inside a uniform struct cannot be assigned");
    if (t.kind === "matrix") {
      const cols: string[] = [];
      for (let c = 0; c < t.cols; c++) cols.push(obj + "." + hlslSafe(e.member) + "_c" + c);
      return "(" + hlslTypeText(w, t) + "(" + cols.join(", ") + "))";
    }
  }
  return base;
}

function hlslIndex(w: HlslW, e: Extract<Expr, { kind: "Index" }>, lvalue: boolean): string {
  const obj = hlslExpr(w, e.object, lvalue);
  const ot = hlslTy(e.object);
  let count = 0;
  if (ot.kind === "array") count = ot.count;
  else if (ot.kind === "vector") count = ot.size;
  else if (ot.kind === "matrix") count = ot.cols;
  const constant = e.index.constValue;
  // A constant lane of a vector is a swizzle: FXC reads `cbuffer.vector[2]` wrong on real GPUs (Intel UHD 620 and NVIDIA MX130, win-d3d12).
  if (ot.kind === "vector" && typeof constant === "number" && constant >= 0 && constant < ot.size) return obj + "." + "xyzw".charAt(constant);
  if (constant !== undefined || count === 0) return obj + "[" + hlslExpr(w, e.index, false) + "]";
  // A dynamic lane read goes through a select chain: FXC miscompiles `cbuffer.vector[i]` (wrong value on Intel UHD 620 and
  // NVIDIA MX130, device removal on WARP; win-d3d12). Writes (`v[i] = x`) keep the indexed form.
  if (ot.kind === "vector" && !lvalue) {
    const tn = hlslTypeText(w, ot);
    const name = "ntwg_lane_" + tn;
    const lanes = "xyzw";
    let chain = "v." + lanes.charAt(ot.size - 1);
    for (let i = ot.size - 2; i >= 0; i--) chain = "(i == " + i + "u ? v." + lanes.charAt(i) + " : " + chain + ")";
    hlslNeed(w, name, hlslTypeText(w, scalarType(ot.scalar)) + " " + name + "(" + tn + " v, uint i) { return " + chain + "; }");
    return name + "(" + obj + ", (uint)(" + hlslExpr(w, e.index, false) + "))";
  }
  return obj + "[min((uint)(" + hlslExpr(w, e.index, false) + "), " + (count - 1) + "u)]";
}

function hlslDivHelper(w: HlslW, op: string, t: Type): string {
  const tn = hlslTypeText(w, t);
  const name = (op === "/" ? "ntwg_div_" : "ntwg_mod_") + tn;
  if (w.helperNames.indexOf(name) >= 0) return name;
  const sc = scalarKindOf(t);
  const unsigned = sc === "u32";
  if (t.kind === "vector") {
    const inner = hlslDivHelper(w, op, scalarType(t.scalar));
    const parts: string[] = [];
    const lanes = "xyzw";
    for (let i = 0; i < t.size; i++) parts.push(inner + "(a." + lanes.charAt(i) + ", b." + lanes.charAt(i) + ")");
    hlslNeed(w, name, tn + " " + name + "(" + tn + " a, " + tn + " b) { return " + tn + "(" + parts.join(", ") + "); }");
    return name;
  }
  if (unsigned) {
    hlslNeed(w, name, "uint " + name + "(uint a, uint b) { return a " + op + " (b == 0u ? 1u : b); }");
  } else {
    // through uint: the signed divide is a slow instruction (X3556) and MIN / -1 must wrap
    const abs = "uint ua = a < 0 ? 0u - asuint(a) : asuint(a); uint ub = b < 0 ? 0u - asuint(b) : asuint(b); ub = ub == 0u ? 1u : ub;";
    if (op === "/") hlslNeed(w, name, "int " + name + "(int a, int b) { " + abs + " uint q = ua / ub; return ((a ^ b) < 0) ? asint(0u - q) : asint(q); }");
    else hlslNeed(w, name, "int " + name + "(int a, int b) { " + abs + " uint r = ua % ub; return a < 0 ? asint(0u - r) : asint(r); }");
  }
  return name;
}

function hlslBinary(w: HlslW, e: Extract<Expr, { kind: "Binary" }>): string {
  const op = e.op;
  const ta = hlslTy(e.left);
  const tb = hlslTy(e.right);
  const t = hlslTy(e);
  const sa = hlslExpr(w, e.left, false);
  const sb = hlslExpr(w, e.right, false);
  if (op === "*" && (ta.kind === "matrix" || tb.kind === "matrix") && !(ta.kind === "scalar" || tb.kind === "scalar")) {
    return "mul(" + sb + ", " + sa + ")";
  }
  if (op === "/" || op === "%") {
    if (hlslIsInt(t)) {
      const name = hlslDivHelper(w, op, t);
      return name + "(" + hlslSplat(w, t, sa, ta) + ", " + hlslSplat(w, t, sb, tb) + ")";
    }
    if (op === "%") return "fmod(" + hlslSplat(w, t, sa, ta) + ", " + hlslSplat(w, t, sb, tb) + ")";
  }
  if (op === "<<" || op === ">>") return "(" + sa + " " + op + " (" + sb + " & 31u))";
  if ((op === "&&" || op === "||") && hlslHasUserCall(e.right)) {
    hlslFail(w, e.pos, "'" + op + "' with a function call on the right is not supported (HLSL does not short-circuit)");
  }
  return "(" + sa + " " + op + " " + sb + ")";
}

function hlslArgs(w: HlslW, c: CallExpr): string[] {
  const out: string[] = [];
  for (let i = 0; i < c.args.length; i++) out.push(hlslExpr(w, hlslArgExpr(c.args, i), false));
  return out;
}

function hlslCall(w: HlslW, c: CallExpr): string {
  const ty = hlslTy(c);
  const a = hlslArgs(w, c);
  switch (c.callKind) {
    case "convert": {
      if (c.args.length === 0) return hlslZero(w, ty);
      return "((" + hlslTypeText(w, ty) + ")(" + hlslText(a, 0) + "))";
    }
    case "vector":
    case "matrix":
      if (c.args.length === 0) return hlslZero(w, ty);
      if (c.args.length === 1) return "((" + hlslTypeText(w, ty) + ")(" + hlslText(a, 0) + "))";
      return hlslTypeText(w, ty) + "(" + a.join(", ") + ")";
    case "array":
      if (c.args.length === 0) return hlslZero(w, ty);
      hlslFail(w, c.pos, "an array constructor is only supported as the initializer of a declaration");
      return "0";
    case "struct": {
      if (c.args.length === 0 || ty.kind !== "struct") return hlslZero(w, ty);
      return hlslStructCtor(w, ty) + "(" + a.join(", ") + ")";
    }
    case "bitcast": {
      const from = scalarKindOf(hlslTy(hlslArgExpr(c.args, 0)));
      const to = scalarKindOf(ty);
      if (from === to) return hlslText(a, 0);
      const fn = to === "f32" ? "asfloat" : to === "i32" ? "asint" : "asuint";
      return fn + "(" + hlslText(a, 0) + ")";
    }
    case "user": {
      const fn = c.fn;
      return (fn === null ? hlslSafe(c.name) : hlslFnName(fn)) + "(" + a.join(", ") + ")";
    }
    default:
      return hlslBuiltin(w, c, a);
  }
}

function hlslFnName(f: FnDecl): string {
  return f.stage !== "" ? "ntwg_fn_" + f.mangled : hlslSafe(f.mangled);
}

// A function that builds a struct from its members (HLSL structs have no constructors). Padding members
// and the columns of a flat matrix are filled in.
function hlslStructCtor(w: HlslW, st: StructType): string {
  const name = "ntwg_new_" + hlslSafe(st.name);
  if (w.helperNames.indexOf(name) >= 0) return name;
  const sn = hlslSafe(st.name);
  const params: string[] = [];
  const body: string[] = [];
  const host = hlslIsHostStruct(w, st);
  for (let i = 0; i < st.members.length; i++) {
    const m = st.members[i];
    if (m === undefined) continue;
    params.push(hlslDecl(w, m.ty, "a" + i));
    if (host && hlslIsFlatMatrix(m.ty) && m.ty.kind === "matrix") {
      for (let c = 0; c < m.ty.cols; c++) body.push("r." + hlslSafe(m.name) + "_c" + c + " = a" + i + "[" + c + "];");
    } else {
      body.push("r." + hlslSafe(m.name) + " = a" + i + ";");
    }
  }
  hlslNeed(w, name, sn + " " + name + "(" + params.join(", ") + ") { " + sn + " r = (" + sn + ")0; " + body.join(" ") + " return r; }");
  return name;
}

function hlslBuiltin(w: HlslW, c: CallExpr, a: string[]): string {
  const name = c.name;
  const ty = hlslTy(c);
  const a0 = hlslText(a, 0);
  const a1 = hlslText(a, 1);
  const a2 = hlslText(a, 2);
  const argTy = c.args.length > 0 ? hlslTy(hlslArgExpr(c.args, 0)) : TY_VOID;
  switch (name) {
    case "fract": return "frac(" + a0 + ")";
    case "inverseSqrt": return "rsqrt(" + a0 + ")";
    case "mix": return "lerp(" + a.join(", ") + ")";
    case "fma": return "mad(" + a.join(", ") + ")";
    // WGSL leaves plain derivatives to the implementation; a coarse one changes the width of every derivative-based
    // anti-aliased edge (the UI shaders), so plain dpdx/dpdy/fwidth are the FINE variants, as in the SPIR-V and MSL writers.
    case "dpdx": return "ddx_fine(" + a0 + ")";
    case "dpdy": return "ddy_fine(" + a0 + ")";
    case "fwidth": return "(abs(ddx_fine(" + a0 + ")) + abs(ddy_fine(" + a0 + ")))";
    case "dpdxCoarse": return "ddx_coarse(" + a0 + ")";
    case "dpdxFine": return "ddx_fine(" + a0 + ")";
    case "dpdyCoarse": return "ddy_coarse(" + a0 + ")";
    case "dpdyFine": return "ddy_fine(" + a0 + ")";
    case "fwidthCoarse": return "(abs(ddx_coarse(" + a0 + ")) + abs(ddy_coarse(" + a0 + ")))";
    case "fwidthFine": return "(abs(ddx_fine(" + a0 + ")) + abs(ddy_fine(" + a0 + ")))";
    case "abs":
      // abs of an unsigned integer is the identity (HLSL has no abs for uint)
      return scalarKindOf(ty) === "u32" ? a0 : "abs(" + a0 + ")";
    case "sign":
      // HLSL's sign returns an int
      return hlslIsFloat(ty) ? "((" + hlslTypeText(w, ty) + ")sign(" + a0 + "))" : "sign(" + a0 + ")";
    case "all":
    case "any":
      return argTy.kind === "scalar" ? a0 : name + "(" + a0 + ")";
    case "length":
      return argTy.kind === "scalar" ? "abs(" + a0 + ")" : "length(" + a0 + ")";
    case "distance":
      return argTy.kind === "scalar" ? "abs(" + a0 + " - " + a1 + ")" : "distance(" + a0 + ", " + a1 + ")";
    case "dot": {
      if (hlslIsInt(argTy) && argTy.kind === "vector") {
        const tn = hlslTypeText(w, argTy);
        const sn = hlslScalarName(w, argTy.scalar);
        const parts: string[] = [];
        const lanes = "xyzw";
        for (let i = 0; i < argTy.size; i++) parts.push("a." + lanes.charAt(i) + " * b." + lanes.charAt(i));
        hlslNeed(w, "ntwg_dot_" + tn, sn + " ntwg_dot_" + tn + "(" + tn + " a, " + tn + " b) { return " + parts.join(" + ") + "; }");
        return "ntwg_dot_" + tn + "(" + a0 + ", " + a1 + ")";
      }
      return "dot(" + a0 + ", " + a1 + ")";
    }
    case "select": {
      const cond = hlslTy(hlslArgExpr(c.args, 2));
      if (cond.kind !== "vector") return "(" + a2 + " ? " + a1 + " : " + a0 + ")";
      const tn = hlslTypeText(w, ty);
      const cn = hlslTypeText(w, cond);
      const hn = "ntwg_select_" + tn;
      const parts: string[] = [];
      const lanes = "xyzw";
      for (let i = 0; i < cond.size; i++) {
        const l = lanes.charAt(i);
        parts.push("c." + l + " ? t." + l + " : f." + l);
      }
      hlslNeed(w, hn, tn + " " + hn + "(" + tn + " f, " + tn + " t, " + cn + " c) { return " + tn + "(" + parts.join(", ") + "); }");
      return hn + "(" + a0 + ", " + a1 + ", " + a2 + ")";
    }
    case "asinh":
    case "acosh":
    case "atanh": {
      const tn = hlslTypeText(w, ty);
      const hn = "ntwg_" + name + "_" + tn;
      let body: string;
      if (name === "asinh") body = "log(x + sqrt(x * x + 1.0))";
      else if (name === "acosh") body = "log(x + sqrt(x * x - 1.0))";
      else body = "0.5 * log((1.0 + x) / (1.0 - x))";
      hlslNeed(w, hn, tn + " " + hn + "(" + tn + " x) { return " + body + "; }");
      return hn + "(" + a0 + ")";
    }
    case "textureSample": return hlslTextureSample(c, a, false);
    case "textureSampleLevel": return hlslTextureSample(c, a, true);
    case "textureLoad": return hlslTextureLoad(c, a);
    case "textureDimensions": return hlslTextureDims(w, c, a, false);
    case "textureNumLevels": return hlslTextureDims(w, c, a, true);
    default:
      // ceil floor sqrt sin cos tan asin acos atan sinh cosh tanh exp exp2 log log2 trunc saturate radians
      // degrees round pow atan2 step reflect min max clamp smoothstep normalize cross transpose ddx fwidth
      return name + "(" + a.join(", ") + ")";
  }
}

function hlslCallTexture(c: CallExpr): TextureType | null {
  const t = hlslTy(hlslArgExpr(c.args, 0));
  return t.kind === "texture" ? t : null;
}

function hlslIsArrayDim(dim: string): boolean {
  return dim === "2d_array" || dim === "cube_array";
}

function hlslTextureSample(c: CallExpr, a: string[], level: boolean): string {
  const t = hlslCallTexture(c);
  if (t === null) return "0";
  let coord = hlslText(a, 2);
  let next = 3;
  if (hlslIsArrayDim(t.dim)) {
    coord = (t.dim === "2d_array" ? "float3(" : "float4(") + coord + ", (float)(" + hlslText(a, 3) + "))";
    next = 4;
  }
  const method = level ? "SampleLevel" : "Sample";
  const tail = level ? ", " + hlslText(a, next) : "";
  return hlslText(a, 0) + "." + method + "(" + hlslText(a, 1) + ", " + coord + tail + ")";
}

function hlslTextureLoad(c: CallExpr, a: string[]): string {
  const t = hlslCallTexture(c);
  if (t === null) return "0";
  const n = t.dim === "1d" ? 1 : t.dim === "3d" ? 3 : 2;
  const coord = n === 1 ? "(int)(" + hlslText(a, 1) + ")" : "(int" + n + ")(" + hlslText(a, 1) + ")";
  let next = 2;
  const parts: string[] = [coord];
  if (hlslIsArrayDim(t.dim)) {
    parts.push("(int)(" + hlslText(a, 2) + ")");
    next = 3;
  }
  const last = "(int)(" + hlslText(a, next) + ")";
  if (t.multisampled) return hlslText(a, 0) + ".Load(" + coord + ", " + last + ")";
  parts.push(last);
  const size = n + (hlslIsArrayDim(t.dim) ? 1 : 0) + 1;
  return hlslText(a, 0) + ".Load(int" + size + "(" + parts.join(", ") + "))";
}

function hlslTextureDims(w: HlslW, c: CallExpr, a: string[], levels: boolean): string {
  const t = hlslCallTexture(c);
  if (t === null) return "0u";
  const tex = hlslTextureName(w, t);
  let clean = "";
  for (let i = 0; i < tex.length; i++) {
    const ch = tex.charAt(i);
    clean += (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9") ? ch : "_";
  }
  const name = "ntwg_" + (levels ? "levels_" : "dims_") + clean;
  let ret = "uint2";
  let lines: string;
  if (t.multisampled) {
    ret = "uint2";
    lines = "uint w, h, s; t.GetDimensions(w, h, s); return " + (levels ? "1u" : "uint2(w, h)") + ";";
  } else if (t.dim === "1d") {
    ret = "uint";
    lines = "uint w, n; t.GetDimensions(lv, w, n); return " + (levels ? "n" : "w") + ";";
  } else if (t.dim === "3d") {
    ret = "uint3";
    lines = "uint w, h, d, n; t.GetDimensions(lv, w, h, d, n); return " + (levels ? "n" : "uint3(w, h, d)") + ";";
  } else if (hlslIsArrayDim(t.dim)) {
    lines = "uint w, h, e, n; t.GetDimensions(lv, w, h, e, n); return " + (levels ? "n" : "uint2(w, h)") + ";";
  } else {
    lines = "uint w, h, n; t.GetDimensions(lv, w, h, n); return " + (levels ? "n" : "uint2(w, h)") + ";";
  }
  if (levels) ret = "uint";
  hlslNeed(w, name, ret + " " + name + "(" + tex + " t, uint lv) { " + lines + " }");
  const lv = !levels && a.length > 1 ? "(uint)(" + hlslText(a, 1) + ")" : "0u";
  return name + "(" + hlslText(a, 0) + ", " + lv + ")";
}

// ---- statements ----------------------------------------------------------------------------------------

function hlslIndent(n: number): string {
  let s = "";
  for (let i = 0; i < n; i++) s += "  ";
  return s;
}

function hlslEmit(w: HlslW, depth: number, text: string): void {
  w.lines.push(hlslIndent(depth) + text);
}

function hlslDeclText(w: HlslW, s: Extract<Stmt, { kind: "Decl" }>): string {
  const sym = s.sym;
  const name = sym !== null && sym.kind === "local" ? hlslSafe(sym.mangled) : hlslSafe(s.name);
  const ty = s.ty === null ? TY_VOID : s.ty;
  if (s.init === null) return hlslDecl(w, ty, name) + " = " + hlslZero(w, ty);
  return hlslDecl(w, ty, name) + " = " + hlslInit(w, s.init);
}

function hlslInline(w: HlslW, s: Stmt): string {
  switch (s.kind) {
    case "Decl":
      return hlslDeclText(w, s);
    case "Assign":
      return hlslAssign(w, s);
    case "IncDec": {
      const lane = hlslDynamicLane(w, s.target);
      if (lane !== null) {
        const one = hlslLiteral(1, lane.scalar);
        return lane.object + " = " + lane.setter + "(" + lane.object + ", " + lane.index + ", " + lane.object + "[" + lane.index + "] " + s.op.charAt(0) + " " + one + ")";
      }
      return hlslExpr(w, s.target, true) + s.op;
    }
    case "CallStmt":
      return hlslExpr(w, s.call, false);
    default:
      return "";
  }
}

// `v[k] = x` with a vector `v` and a dynamic `k`: HLSL cannot store through a dynamic vector index, so the
// store goes through a helper that rebuilds the vector.
interface HlslLane {
  object: string;
  index: string;
  setter: string;
  scalar: ScalarKind;
}

function hlslDynamicLane(w: HlslW, target: Expr): HlslLane | null {
  if (target.kind !== "Index" || target.index.constValue !== undefined) return null;
  const ot = hlslTy(target.object);
  if (ot.kind === "matrix") {
    hlslFail(w, target.pos, "a store through a dynamic matrix index is not supported by the HLSL writer");
    return null;
  }
  if (ot.kind !== "vector") return null;
  const tn = hlslTypeText(w, ot);
  const sn = hlslScalarName(w, ot.scalar);
  const setter = "ntwg_setlane_" + tn;
  const parts: string[] = [];
  const lanes = "xyzw";
  for (let i = 0; i < ot.size; i++) parts.push("i == " + i + "u ? x : v." + lanes.charAt(i));
  hlslNeed(w, setter, tn + " " + setter + "(" + tn + " v, uint i, " + sn + " x) { return " + tn + "(" + parts.join(", ") + "); }");
  const object = hlslExpr(w, target.object, true);
  const index = "min((uint)(" + hlslExpr(w, target.index, false) + "), " + (ot.size - 1) + "u)";
  return { object, index, setter, scalar: ot.scalar };
}

// The value of `cur op rhs` for a compound assignment.
function hlslCompound(w: HlslW, bop: string, cur: string, lt: Type, rhs: string, rt: Type): string {
  if (bop === "<<" || bop === ">>") return "(" + cur + " " + bop + " (" + rhs + " & 31u))";
  if ((bop === "/" || bop === "%") && hlslIsInt(lt)) {
    return hlslDivHelper(w, bop, lt) + "(" + cur + ", " + hlslSplat(w, lt, rhs, rt) + ")";
  }
  if (bop === "%") return "fmod(" + cur + ", " + hlslSplat(w, lt, rhs, rt) + ")";
  if (bop === "*" && rt.kind === "matrix" && (lt.kind === "matrix" || lt.kind === "vector")) return "mul(" + rhs + ", " + cur + ")";
  return "(" + cur + " " + bop + " " + rhs + ")";
}

function hlslAssign(w: HlslW, s: Extract<Stmt, { kind: "Assign" }>): string {
  if (s.lhs === null) {
    w.scratch++;
    const t = hlslTy(s.rhs);
    return hlslDecl(w, t, "ntwg_ignored" + w.scratch) + " = " + hlslExpr(w, s.rhs, false);
  }
  const rhs = hlslExpr(w, s.rhs, false);
  const lane = hlslDynamicLane(w, s.lhs);
  if (lane !== null) {
    const value = s.op === "=" ? rhs : hlslCompound(w, s.op.slice(0, s.op.length - 1), lane.object + "[" + lane.index + "]", hlslTy(s.lhs), rhs, hlslTy(s.rhs));
    return lane.object + " = " + lane.setter + "(" + lane.object + ", " + lane.index + ", " + value + ")";
  }
  const lhs = hlslExpr(w, s.lhs, true);
  if (s.op === "=") return lhs + " = " + rhs;
  const bop = s.op.slice(0, s.op.length - 1);
  const lt = hlslTy(s.lhs);
  const rt = hlslTy(s.rhs);
  const plain = bop !== "<<" && bop !== ">>" && bop !== "%" && !((bop === "/") && hlslIsInt(lt)) && !(bop === "*" && rt.kind === "matrix");
  if (plain) return lhs + " " + s.op + " " + rhs;
  return lhs + " = " + hlslCompound(w, bop, lhs, lt, rhs, rt);
}

function hlslEndsWithReturn(stmts: Stmt[]): boolean {
  const last = stmts[stmts.length - 1];
  return last !== undefined && last.kind === "Return";
}

// Statements of a block. `if (c) { ...; return x; } rest` is written `if (c) { ...; return x; } else { rest }`:
// the compiler reports X4000 ("potentially uninitialized variable") for the early return otherwise, and
// fails with an internal error when a derivative follows it.
function hlslBlockBody(w: HlslW, stmts: Stmt[], depth: number): void {
  for (let i = 0; i < stmts.length; i++) {
    const s = stmts[i];
    if (s === undefined) continue;
    if (s.kind === "If" && s.else === null && i < stmts.length - 1 && hlslEndsWithReturn(s.then.stmts)) {
      hlslEmit(w, depth, "if (" + hlslExpr(w, s.cond, false) + ") {");
      hlslBlockBody(w, s.then.stmts, depth + 1);
      hlslEmit(w, depth, "} else {");
      hlslBlockBody(w, stmts.slice(i + 1), depth + 1);
      hlslEmit(w, depth, "}");
      return;
    }
    hlslStmt(w, s, depth);
  }
}

function hlslStmt(w: HlslW, s: Stmt, depth: number): void {
  switch (s.kind) {
    case "Block":
      hlslEmit(w, depth, "{");
      hlslBlockBody(w, s.stmts, depth + 1);
      hlslEmit(w, depth, "}");
      return;
    case "Decl": {
      // abstract scalar constants have no storage: uses print their value
      const sym = s.sym;
      const ty = s.ty;
      if (sym !== null && sym.kind === "local" && s.declKind === "const" && ty !== null && ty.kind === "scalar" && (ty.scalar === "ai" || ty.scalar === "af")) return;
      hlslEmit(w, depth, hlslDeclText(w, s) + ";");
      return;
    }
    case "Assign":
    case "IncDec":
    case "CallStmt":
      hlslEmit(w, depth, hlslInline(w, s) + ";");
      return;
    case "If": {
      hlslEmit(w, depth, "if (" + hlslExpr(w, s.cond, false) + ") {");
      hlslBlockBody(w, s.then.stmts, depth + 1);
      let e: Stmt | null = s.else;
      while (e !== null) {
        if (e.kind === "If") {
          hlslEmit(w, depth, "} else if (" + hlslExpr(w, e.cond, false) + ") {");
          hlslBlockBody(w, e.then.stmts, depth + 1);
          e = e.else;
        } else if (e.kind === "Block") {
          hlslEmit(w, depth, "} else {");
          hlslBlockBody(w, e.stmts, depth + 1);
          e = null;
        } else {
          e = null;
        }
      }
      hlslEmit(w, depth, "}");
      return;
    }
    case "For": {
      // the braces keep the loop variable out of the enclosing scope (the compiler leaks it otherwise)
      const init = s.init === null ? "" : hlslInline(w, s.init);
      const cond = s.cond === null ? "" : hlslExpr(w, s.cond, false);
      const update = s.update === null ? "" : hlslInline(w, s.update);
      hlslEmit(w, depth, "{");
      hlslEmit(w, depth + 1, "for (" + init + "; " + cond + "; " + update + ") {");
      w.ctx.push({ loop: true, flag: "", used: false });
      hlslBlockBody(w, s.body.stmts, depth + 2);
      w.ctx.pop();
      hlslEmit(w, depth + 1, "}");
      hlslEmit(w, depth, "}");
      return;
    }
    case "While":
      hlslEmit(w, depth, "while (" + hlslExpr(w, s.cond, false) + ") {");
      w.ctx.push({ loop: true, flag: "", used: false });
      hlslBlockBody(w, s.body.stmts, depth + 1);
      w.ctx.pop();
      hlslEmit(w, depth, "}");
      return;
    case "Switch": {
      // `continue` is not allowed inside a switch: a flag set before the `break` lets the code after the
      // switch do the continue
      w.scratch++;
      const start = w.lines.length;
      const flag = "ntwg_cont" + w.scratch;
      const mine: HlslCtx = { loop: false, flag, used: false };
      w.ctx.push(mine);
      hlslEmit(w, depth, "switch (" + hlslExpr(w, s.selector, false) + ") {");
      for (let i = 0; i < s.cases.length; i++) {
        const c = s.cases[i];
        if (c === undefined) continue;
        for (let k = 0; k < c.selectors.length; k++) hlslEmit(w, depth + 1, "case " + hlslExpr(w, hlslArgExpr(c.selectors, k), false) + ":");
        if (c.isDefault) hlslEmit(w, depth + 1, "default:");
        hlslEmit(w, depth + 1, "{");
        hlslBlockBody(w, c.body.stmts, depth + 2);
        hlslEmit(w, depth + 2, "break;");
        hlslEmit(w, depth + 1, "}");
      }
      hlslEmit(w, depth, "}");
      w.ctx.pop();
      if (mine.used) {
        w.lines.splice(start, 0, hlslIndent(depth) + "bool " + flag + " = false;");
        hlslEmit(w, depth, "if (" + flag + ") {");
        hlslContinue(w, depth + 1);
        hlslEmit(w, depth, "}");
      }
      return;
    }
    case "Break":
      hlslEmit(w, depth, "break;");
      return;
    case "Continue":
      hlslContinue(w, depth);
      return;
    case "Discard":
      hlslEmit(w, depth, "clip(-1.0);");
      return;
    case "Return":
      hlslEmit(w, depth, s.value === null ? "return;" : "return " + hlslExpr(w, s.value, false) + ";");
      return;
  }
}

function hlslContinue(w: HlslW, depth: number): void {
  const top = w.ctx[w.ctx.length - 1];
  if (top === undefined || top.loop) {
    hlslEmit(w, depth, "continue;");
    return;
  }
  top.used = true;
  hlslEmit(w, depth, "{ " + top.flag + " = true; break; }");
}

function hlslWriteFn(w: HlslW, f: FnDecl): void {
  w.fn = f;
  w.ctx = [];
  const params: string[] = [];
  for (let i = 0; i < f.params.length; i++) {
    const p = f.params[i];
    if (p === undefined) continue;
    const sym = p.sym;
    const name = sym !== null && sym.kind === "param" ? hlslSafe(sym.mangled) : hlslSafe(p.name);
    params.push(hlslDecl(w, p.ty === null ? TY_VOID : p.ty, name));
  }
  const rt = f.returnTy;
  if (rt !== null && rt.kind === "array") hlslFail(w, f.pos, "functions returning arrays are not supported by the HLSL writer");
  const ret = rt === null ? "void" : hlslTypeText(w, rt);
  w.lines.push(ret + " " + hlslFnName(f) + "(" + params.join(", ") + ") {");
  hlslBlockBody(w, f.body.stmts, 1);
  w.lines.push("}");
  w.lines.push("");
}

// ---- stage interface ----------------------------------------------------------------------------------------

interface HlslAttrIo {
  loc: number;
  builtin: string;
  interp: string;
  samp: string;
}

function hlslAttrIo(attrs: Attr[]): HlslAttrIo {
  const r: HlslAttrIo = { loc: -1, builtin: "", interp: "", samp: "" };
  for (let k = 0; k < attrs.length; k++) {
    const a = attrs[k];
    if (a === undefined) continue;
    const first = a.args[0];
    if (a.name === "location" && first !== undefined && first.constValue !== undefined) r.loc = first.constValue;
    else if (a.name === "builtin" && first !== undefined && first.kind === "Ident") r.builtin = first.name;
    else if (a.name === "interpolate" && first !== undefined && first.kind === "Ident") {
      r.interp = first.name;
      const second = a.args[1];
      if (second !== undefined && second.kind === "Ident") r.samp = second.name;
    }
  }
  return r;
}

function hlslBuiltinSemantic(b: string): string {
  switch (b) {
    case "position": return "SV_Position";
    case "vertex_index": return "SV_VertexID";
    case "instance_index": return "SV_InstanceID";
    case "front_facing": return "SV_IsFrontFace";
    case "sample_index": return "SV_SampleIndex";
    case "sample_mask": return "SV_Coverage";
    case "frag_depth": return "SV_Depth";
    default: return "";
  }
}

function hlslInterpolation(info: IoInfo): string {
  const scalar = scalarKindOf(info.type);
  const isInt = scalar === "i32" || scalar === "u32";
  if (info.interpolation === "flat" || (isInt && info.interpolation === "")) return "nointerpolation ";
  let out = "";
  if (info.interpolation === "linear") out += "noperspective ";
  if (info.sampling === "centroid") out += "centroid ";
  else if (info.sampling === "sample") out += "sample ";
  return out;
}

interface HlslIoField {
  field: string;
  info: IoInfo;
  // the WGSL value this field carries: a parameter or output (and the member of its struct, or "")
  owner: string;
  member: string;
}

function hlslSemantic(stage: string, input: boolean, info: IoInfo): string {
  if (info.builtin !== "") return hlslBuiltinSemantic(info.builtin);
  if (stage === "fragment" && !input) return "SV_Target" + info.location;
  return "TEXCOORD" + info.location;
}

// Locations ascending, builtins last: the same order on both sides of a stage boundary.
function hlslSortIo(fields: HlslIoField[]): HlslIoField[] {
  const out: HlslIoField[] = fields.slice();
  for (let i = 1; i < out.length; i++) {
    const cur = out[i];
    if (cur === undefined) continue;
    let j = i - 1;
    while (j >= 0) {
      const prev = out[j];
      if (prev === undefined || hlslIoRank(prev) <= hlslIoRank(cur)) break;
      out[j + 1] = prev;
      j--;
    }
    out[j + 1] = cur;
  }
  return out;
}

function hlslIoRank(f: HlslIoField): number {
  return f.info.builtin !== "" ? 1000 + f.info.location : f.info.location;
}

function hlslIoStruct(w: HlslW, name: string, stage: string, input: boolean, fields: HlslIoField[]): string[] {
  const out: string[] = ["struct " + name + " {"];
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (f === undefined) continue;
    const varying = f.info.builtin === "" && !(stage === "fragment" && !input) && !(stage === "vertex" && input);
    const mod = varying ? hlslInterpolation(f.info) : "";
    out.push("  " + mod + hlslTypeText(w, f.info.type) + " " + f.field + " : " + hlslSemantic(stage, input, f.info) + ";");
  }
  out.push("};");
  return out;
}

function hlslIoInfo(name: string, ty: Type, location: number, builtin: string, interpolation: string, sampling: string): IoInfo {
  return { name, type: ty, location, builtin, interpolation, sampling };
}

function hlslWriteWrapper(w: HlslW, f: FnDecl, out: string[], inputInfos: IoInfo[], outputInfos: IoInfo[]): void {
  const stage = f.stage;
  const ep = hlslSafe(f.mangled);
  const inName = "ntwg_" + f.mangled + "_in";
  const outName = "ntwg_" + f.mangled + "_out";
  const inputs: HlslIoField[] = [];
  const body: string[] = [];
  const callArgs: string[] = [];
  let n = 0;
  for (let i = 0; i < f.params.length; i++) {
    const p = f.params[i];
    if (p === undefined) continue;
    const pty = p.ty === null ? TY_VOID : p.ty;
    const a = hlslAttrIo(p.attrs);
    if (a.loc >= 0 || a.builtin !== "") {
      const info = hlslIoInfo(p.name, pty, a.loc, a.builtin, a.interp, a.samp);
      inputInfos.push(info);
      const field = "i" + n++ + "_" + hlslSafe(p.name);
      inputs.push({ field, info, owner: p.name, member: "" });
      callArgs.push("ntwg_i." + field);
    } else if (pty.kind === "struct") {
      const local = "ntwg_p" + i;
      body.push("  " + hlslTypeText(w, pty) + " " + local + " = (" + hlslTypeText(w, pty) + ")0;");
      for (let k = 0; k < pty.members.length; k++) {
        const m = pty.members[k];
        if (m === undefined) continue;
        const info = hlslIoInfo(m.name, m.ty, m.location, m.builtin, m.interpolation, m.sampling);
        inputInfos.push(info);
        const field = "i" + n++ + "_" + hlslSafe(m.name);
        inputs.push({ field, info, owner: p.name, member: m.name });
        body.push("  " + local + "." + hlslSafe(m.name) + " = ntwg_i." + field + ";");
      }
      callArgs.push(local);
    }
  }
  const sortedIn = hlslSortIo(inputs);
  if (sortedIn.length > 0) out.push(hlslIoStruct(w, inName, stage, true, sortedIn).join("\n"));

  // outputs
  const outputs: HlslIoField[] = [];
  const rt = f.returnTy;
  const epilogue: string[] = [];
  if (rt !== null) {
    const r = hlslAttrIo(f.returnAttrs);
    if (r.loc >= 0 || r.builtin !== "") {
      const info = hlslIoInfo("result", rt, r.loc, r.builtin, r.interp, r.samp);
      outputInfos.push(info);
      outputs.push({ field: "result", info, owner: "result", member: "" });
      epilogue.push("  ntwg_o.result = ntwg_r;");
    } else if (rt.kind === "struct") {
      for (let k = 0; k < rt.members.length; k++) {
        const m = rt.members[k];
        if (m === undefined) continue;
        const info = hlslIoInfo(m.name, m.ty, m.location, m.builtin, m.interpolation, m.sampling);
        outputInfos.push(info);
        const field = "o" + k + "_" + hlslSafe(m.name);
        outputs.push({ field, info, owner: "result", member: m.name });
        epilogue.push("  ntwg_o." + field + " = ntwg_r." + hlslSafe(m.name) + ";");
      }
    }
  }
  const sortedOut = hlslSortIo(outputs);
  if (sortedOut.length > 0) out.push(hlslIoStruct(w, outName, stage, false, sortedOut).join("\n"));

  const params = sortedIn.length > 0 ? inName + " ntwg_i" : "";
  out.push((sortedOut.length > 0 ? outName : "void") + " " + ep + "(" + params + ") {");
  for (let i = 0; i < body.length; i++) out.push(body[i] ?? "");
  const call = hlslFnName(f) + "(" + callArgs.join(", ") + ")";
  if (rt === null) {
    out.push("  " + call + ";");
  } else {
    out.push("  " + hlslTypeText(w, rt) + " ntwg_r = " + call + ";");
    if (sortedOut.length > 0) {
      out.push("  " + outName + " ntwg_o;");
      for (let i = 0; i < epilogue.length; i++) out.push(epilogue[i] ?? "");
      out.push("  return ntwg_o;");
    }
  }
  out.push("}");
}

// ---- resources -----------------------------------------------------------------------------------------

function hlslSlotFor(w: HlslW, g: GlobalVarDecl): BindingSlot | null {
  for (let i = 0; i < w.slots.length; i++) {
    const s = w.slots[i];
    if (s !== undefined && s.group === g.group && s.binding === g.binding) return s;
  }
  return null;
}

function hlslResourceKind(g: GlobalVarDecl): ResourceInfo["kind"] {
  const t = g.ty;
  if (t !== null && t.kind === "texture") return "texture";
  if (t !== null && t.kind === "sampler") return t.comparison ? "comparison-sampler" : "sampler";
  return "uniform-buffer";
}

// Register number of a resource: its binding unless the caller supplied a slot.
function hlslRegister(w: HlslW, g: GlobalVarDecl, kind: ResourceInfo["kind"]): number {
  const slot = hlslSlotFor(w, g);
  if (slot === null) return g.binding;
  const n = kind === "texture" ? slot.texture : kind === "uniform-buffer" ? slot.buffer : slot.sampler;
  return n >= 0 ? n : g.binding;
}

function hlslResourceLine(w: HlslW, g: GlobalVarDecl, info: ResourceInfo): string {
  const t = g.ty === null ? TY_VOID : g.ty;
  const name = hlslSafe(g.mangled);
  const space = ", space" + g.group + ")";
  if (t.kind === "texture") return hlslTextureName(w, t) + " " + name + " : register(t" + info.slot + space + ";";
  if (t.kind === "sampler") return (t.comparison ? "SamplerComparisonState " : "SamplerState ") + name + " : register(s" + info.slot + space + ";";
  if (g.addressSpace !== "uniform") {
    hlslFail(w, g.pos, "'" + g.addressSpace + "' variables are not supported by the HLSL writer");
    return "";
  }
  const bad = hlslCheckType(t);
  if (bad !== "") hlslFail(w, g.pos, "uniform '" + g.name + "' cannot be laid out in HLSL: " + bad);
  if (t.kind === "struct") return "ConstantBuffer<" + hlslTypeText(w, t) + "> " + name + " : register(b" + info.slot + space + ";";
  if (hlslIsFlatMatrix(t)) {
    hlslFail(w, g.pos, "a uniform matrix with two rows is only supported inside a struct");
    return "";
  }
  const decl = t.kind === "matrix" ? "row_major " + hlslTypeText(w, t) + " " + name : hlslDecl(w, t, name);
  return "cbuffer ntwg_cb_" + g.mangled + " : register(b" + info.slot + space + " { " + decl + "; };";
}

// ---- module ------------------------------------------------------------------------------------------------

function hlslCollectFns(f: FnDecl, out: FnDecl[]): void {
  if (out.indexOf(f) >= 0) return;
  for (let i = 0; i < f.calls.length; i++) {
    const c = f.calls[i];
    if (c !== undefined) hlslCollectFns(c, out);
  }
  out.push(f);
}

function hlslOrderStructs(w: HlslW): StructType[] {
  const order: StructType[] = [];
  const add = (t: Type): void => {
    if (t.kind === "struct") {
      for (let i = 0; i < t.members.length; i++) {
        const m = t.members[i];
        if (m !== undefined) add(m.ty);
      }
      if (order.indexOf(t) < 0) order.push(t);
    } else if (t.kind === "array") {
      add(t.elem);
    }
  };
  // the list grows while member types are registered: walk by index
  for (let i = 0; i < w.structs.length; i++) {
    const s = w.structs[i];
    if (s !== undefined) add(s);
  }
  return order;
}

export function writeHlsl(checked: CheckedModule, entryName: string, options?: HlslOptions): HlslResult {
  const refuse = (diags: Diagnostic[]): HlslResult => ({ ok: false, code: "", profile: "", entryPoint: null, diagnostics: diags });
  for (let i = 0; i < checked.diagnostics.length; i++) {
    if (checked.diagnostics[i]?.severity === "error") return refuse(checked.diagnostics);
  }
  let entry: FnDecl | null = null;
  for (let i = 0; i < checked.fns.length; i++) {
    const f = checked.fns[i];
    if (f !== undefined && f.name === entryName && f.stage !== "") entry = f;
  }
  if (entry === null) {
    return refuse([{ severity: "error", message: "no entry point named '" + entryName + "'", line: 1, col: 1 }]);
  }
  const w: HlslW = {
    checked,
    entry,
    diags: [],
    slots: options !== undefined && options.bindings !== undefined ? options.bindings : [],
    structs: [],
    hostStructs: [],
    helperNames: [],
    helperSources: [],
    constNames: [],
    constLines: [],
    lines: [],
    fn: null,
    scratch: 0,
    f16Reported: false,
    ctx: [],
  };
  if (entry.stage !== "vertex" && entry.stage !== "fragment") {
    hlslFail(w, entry.pos, "the HLSL writer supports vertex and fragment entry points only");
    return refuse(w.diags);
  }

  // globals the entry point reaches
  const used: GlobalVarDecl[] = [];
  for (let i = 0; i < checked.globals.length; i++) {
    const g = checked.globals[i];
    if (g !== undefined && (g.group >= 0 || g.addressSpace === "private") && entry.usedGlobals.indexOf(g) >= 0) used.push(g);
  }
  for (let i = 0; i < used.length; i++) {
    const g = used[i];
    if (g !== undefined && g.addressSpace === "uniform" && g.ty !== null) hlslCollectHost(g.ty, w.hostStructs);
  }

  const resourceLines: string[] = [];
  const resources: ResourceInfo[] = [];
  const privateLines: string[] = [];
  for (let i = 0; i < used.length; i++) {
    const g = used[i];
    if (g === undefined || g.ty === null) continue;
    if (g.addressSpace === "private") {
      const init = g.init !== null ? hlslInit(w, g.init) : hlslZero(w, g.ty);
      privateLines.push("static " + hlslDecl(w, g.ty, hlslSafe(g.mangled)) + " = " + init + ";");
      continue;
    }
    const kind = hlslResourceKind(g);
    const info: ResourceInfo = {
      name: g.name,
      group: g.group,
      binding: g.binding,
      kind,
      type: g.ty,
      slot: hlslRegister(w, g, kind),
      byteSize: kind === "uniform-buffer" ? wgslSizeOf(g.ty) : 0,
    };
    resources.push(info);
  }
  // declaration order: by group, then binding
  const sorted: ResourceInfo[] = resources.slice();
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    if (cur === undefined) continue;
    let j = i - 1;
    while (j >= 0) {
      const prev = sorted[j];
      if (prev === undefined || prev.group < cur.group || (prev.group === cur.group && prev.binding <= cur.binding)) break;
      sorted[j + 1] = prev;
      j--;
    }
    sorted[j + 1] = cur;
  }
  for (let i = 0; i < sorted.length; i++) {
    const info = sorted[i];
    if (info === undefined) continue;
    for (let k = 0; k < used.length; k++) {
      const g = used[k];
      if (g !== undefined && g.group === info.group && g.binding === info.binding && g.addressSpace !== "private") {
        resourceLines.push(hlslResourceLine(w, g, info));
      }
    }
  }

  // functions: helpers first, the entry function last
  const fns: FnDecl[] = [];
  hlslCollectFns(entry, fns);
  for (let i = 0; i < fns.length; i++) {
    const f = fns[i];
    if (f !== undefined) hlslWriteFn(w, f);
  }

  const wrapper: string[] = [];
  const inputInfos: IoInfo[] = [];
  const outputInfos: IoInfo[] = [];
  hlslWriteWrapper(w, entry, wrapper, inputInfos, outputInfos);

  // structs are written last (their types were registered while the rest was generated)
  const structLines: string[] = [];
  const order = hlslOrderStructs(w);
  for (let i = 0; i < order.length; i++) {
    const st = order[i];
    if (st !== undefined) {
      hlslStructDecl(w, st, structLines);
      structLines.push("");
    }
  }
  // writing a struct can register more types (members): make sure every one of them is declared
  let guard = 0;
  while (guard < 8 && hlslOrderStructs(w).length !== order.length) {
    guard++;
    structLines.length = 0;
    const again = hlslOrderStructs(w);
    for (let i = 0; i < again.length; i++) {
      const st = again[i];
      if (st !== undefined) {
        hlslStructDecl(w, st, structLines);
        structLines.push("");
      }
    }
    order.length = 0;
    for (let i = 0; i < again.length; i++) {
      const st = again[i];
      if (st !== undefined) order.push(st);
    }
  }

  let ok = true;
  for (let i = 0; i < w.diags.length; i++) if (w.diags[i]?.severity === "error") ok = false;
  const profile = entry.stage === "vertex" ? "vs_5_1" : "ps_5_1";
  const ep: EntryPointInfo = {
    name: entry.name,
    targetName: hlslSafe(entry.mangled),
    stage: entry.stage,
    inputs: inputInfos,
    outputs: outputInfos,
    resources,
  };
  if (!ok) return refuse(w.diags);

  const parts: string[] = [];
  parts.push("// " + profile + " entry '" + ep.targetName + "'");
  if (structLines.length > 0) parts.push(structLines.join("\n"));
  if (w.helperSources.length > 0) parts.push(w.helperSources.join("\n") + "\n");
  if (w.constLines.length > 0) parts.push(w.constLines.join("\n") + "\n");
  if (resourceLines.length > 0) parts.push(resourceLines.join("\n") + "\n");
  if (privateLines.length > 0) parts.push(privateLines.join("\n") + "\n");
  parts.push(w.lines.join("\n"));
  parts.push(wrapper.join("\n") + "\n");
  return { ok: true, code: parts.join("\n"), profile, entryPoint: ep, diagnostics: w.diags };
}
