// MSL (Metal Shading Language) writer. Consumes a checked module; trusts it.
//
// Semantics the target does not give for free are emitted as small helpers on
// demand: integer division/remainder by zero and MIN/-1, shift-count masking.
// Uniform structs keep the exact WGSL layout (explicit padding, packed vec3
// members) and are guarded by static_assert.
import type { Diagnostic } from "./diagnostic.ts";
import type { CheckedModule } from "./check.ts";
import type {
  CallExpr,
  Expr,
  FnDecl,
  GlobalVarDecl,
  ParamDecl,
  Stmt,
  StructDecl,
} from "./ast.ts";
import type { BindingSlot, EntryPointInfo, IoInfo, ResourceInfo } from "./reflect.ts";
import { formatF32 } from "./f32.ts";
import { alignOf, roundUp, scalarKindOf, wgslSizeOf, typeEquals, typeToString } from "./types.ts";
import type { ScalarKind, StructType, Type } from "./types.ts";

export interface MslOptions {
  bindings?: BindingSlot[];
}

export interface MslResult {
  ok: boolean;
  code: string;
  entryPoints: EntryPointInfo[];
  diagnostics: Diagnostic[];
}

const RESERVED = [
  // C++ / MSL keywords and type names
  "alignas", "alignof", "and", "asm", "auto", "bool", "break", "case", "catch", "char", "class", "const", "constexpr",
  "continue", "decltype", "default", "delete", "do", "double", "else", "enum", "explicit", "export", "extern", "false",
  "float", "for", "friend", "goto", "if", "inline", "int", "long", "main", "mutable", "namespace", "new", "noexcept",
  "not", "nullptr", "operator", "or", "private", "protected", "public", "register", "return", "short", "signed",
  "sizeof", "static", "struct", "switch", "template", "this", "thread", "throw", "true", "try", "typedef", "typeid",
  "typename", "union", "unsigned", "using", "virtual", "void", "volatile", "while", "uint", "uchar", "ushort", "half",
  "constant", "device", "kernel", "vertex", "fragment", "threadgroup", "metal", "sampler", "texture", "out", "in",
  "array", "vec", "matrix", "packed", "atomic", "uint8_t", "int8_t", "ulong", "bfloat",
  // functions the writer emits or that locals must not shadow
  "abs", "min", "max", "clamp", "mix", "step", "smoothstep", "fma", "length", "distance", "normalize", "dot", "cross",
  "select", "all", "any", "transpose", "floor", "ceil", "round", "rint", "trunc", "fract", "sqrt", "rsqrt", "pow", "exp",
  "exp2", "log", "log2", "sin", "cos", "tan", "asin", "acos", "atan", "atan2", "sinh", "cosh", "tanh", "asinh", "acosh",
  "atanh", "saturate", "sign", "reflect", "fmod", "dfdx", "dfdy", "fwidth", "discard_fragment", "level", "static_cast",
];

function safe(name: string): string {
  if (RESERVED.indexOf(name) >= 0 || name.slice(0, 4) === "ntwg" || name.charAt(name.length - 1) === "_" || name.indexOf("__") >= 0) {
    return name + "_";
  }
  return name;
}

interface IoAttr {
  // name of the generated member / parameter
  field: string;
  info: IoInfo;
}

interface Writer {
  checked: CheckedModule;
  diags: Diagnostic[];
  lines: string[];
  helpers: string[];
  helperSources: string[];
  slots: BindingSlot[];
  hostStructs: StructType[];
  // Entry point being written (for `return` rewriting), or null.
  entry: EntryState | null;
  fn: FnDecl | null;
}

interface EntryState {
  fn: FnDecl;
  outName: string;
  // How `return` is rewritten.
  mode: "void" | "single" | "struct";
  outputs: IoAttr[];
}

function fail(w: Writer, pos: { line: number; col: number }, message: string): void {
  w.diags.push({ severity: "error", message, line: pos.line, col: pos.col });
}

// ---- types --------------------------------------------------------------------------

function scalarMsl(s: ScalarKind): string {
  if (s === "bool") return "bool";
  if (s === "i32" || s === "ai") return "int";
  if (s === "u32") return "uint";
  if (s === "f16") return "half";
  return "float";
}

function textureMsl(t: Extract<Type, { kind: "texture" }>): string {
  const sc = scalarMsl(t.sampled);
  let base: string;
  if (t.depth) {
    base = t.dim === "2d" ? (t.multisampled ? "depth2d_ms" : "depth2d") : t.dim === "2d_array" ? "depth2d_array" : t.dim === "cube" ? "depthcube" : "depthcube_array";
  } else if (t.dim === "1d") base = "texture1d";
  else if (t.dim === "2d") base = t.multisampled ? "texture2d_ms" : "texture2d";
  else if (t.dim === "2d_array") base = "texture2d_array";
  else if (t.dim === "3d") base = "texture3d";
  else if (t.dim === "cube") base = "texturecube";
  else base = "texturecube_array";
  return base + "<" + sc + ">";
}

function mslType(t: Type): string {
  if (t.kind === "scalar") return scalarMsl(t.scalar);
  if (t.kind === "vector") return scalarMsl(t.scalar) + t.size;
  if (t.kind === "matrix") return scalarMsl(t.scalar) + t.cols + "x" + t.rows;
  if (t.kind === "array") return "metal::array<" + mslType(t.elem) + ", " + t.count + ">";
  if (t.kind === "struct") return safe(t.name);
  if (t.kind === "texture") return textureMsl(t);
  if (t.kind === "sampler") return "sampler";
  return "void";
}

// ---- literals -----------------------------------------------------------------------

function literal(value: number, s: ScalarKind): string {
  if (s === "bool") return value !== 0 ? "true" : "false";
  if (s === "f32" || s === "af") return formatF32(value);
  if (s === "u32") return String(value) + "u";
  if (value === -2147483648) return "(-2147483647 - 1)";
  return value < 0 ? "(" + String(value) + ")" : String(value);
}

function zeroInit(t: Type): string {
  if (t.kind === "scalar" || t.kind === "vector") return mslType(t) + "(" + zeroOf(t) + ")";
  return "{}";
}

function zeroOf(t: Type): string {
  const s = scalarKindOf(t);
  if (s === "") return "{}";
  return literal(0, s);
}

// ---- helpers emitted on demand -------------------------------------------------------

function needHelper(w: Writer, name: string, source: string): void {
  if (w.helpers.indexOf(name) < 0) {
    w.helpers.push(name);
    w.helperSources.push(source);
  }
}

// ---- layout of host-shareable structs -------------------------------------------------

interface MemberLayout {
  text: string;
  size: number;
  align: number;
}

function memberLayout(t: Type, direct: boolean): MemberLayout {
  if (t.kind === "vector" && t.size === 3 && direct) {
    return { text: "packed_" + scalarMsl(t.scalar) + "3", size: 12, align: 4 };
  }
  return { text: mslType(t), size: wgslSizeOf(t), align: alignOf(t) };
}

function collectHostStructs(t: Type, out: StructType[]): void {
  if (t.kind === "struct") {
    for (let i = 0; i < t.members.length; i++) collectHostStructs(t.members[i]!.ty, out);
    if (out.indexOf(t) < 0) out.push(t);
  } else if (t.kind === "array") {
    collectHostStructs(t.elem, out);
  }
}

function isHostStruct(w: Writer, t: Type): boolean {
  if (t.kind !== "struct") return false;
  for (let i = 0; i < w.hostStructs.length; i++) {
    if (w.hostStructs[i]!.name === t.name) return true;
  }
  return false;
}

function writeStructDecl(w: Writer, st: StructType, host: boolean): void {
  if (!host) {
    w.lines.push("struct " + safe(st.name) + " {");
    for (let i = 0; i < st.members.length; i++) {
      const m = st.members[i]!;
      w.lines.push("  " + mslType(m.ty) + " " + safe(m.name) + ";");
    }
    w.lines.push("};");
    return;
  }
  w.lines.push("struct alignas(" + st.align + ") " + safe(st.name) + " {");
  let off = 0;
  let pad = 0;
  for (let i = 0; i < st.members.length; i++) {
    const m = st.members[i]!;
    const lay = memberLayout(m.ty, true);
    off = roundUp(lay.align, off);
    if (off > m.offset) {
      w.lines.push("  // layout error: member '" + m.name + "' cannot be placed at offset " + m.offset);
      w.diags.push({ severity: "error", message: "struct '" + st.name + "' member '" + m.name + "' cannot be laid out in MSL", line: 1, col: 1 });
    }
    if (off < m.offset) {
      w.lines.push("  char ntwg_pad" + pad + "[" + (m.offset - off) + "];");
      pad++;
      off = m.offset;
    }
    w.lines.push("  " + lay.text + " " + safe(m.name) + ";");
    off += lay.size;
  }
  if (off < st.size) w.lines.push("  char ntwg_pad" + pad + "[" + (st.size - off) + "];");
  w.lines.push("};");
  w.lines.push("static_assert(sizeof(" + safe(st.name) + ") == " + st.size + ", \"" + st.name + " layout\");");
}

// ---- expressions ----------------------------------------------------------------------

function isIntType(t: Type): boolean {
  const s = scalarKindOf(t);
  return s === "i32" || s === "u32" || s === "ai";
}

function isFloatType(t: Type): boolean {
  const s = scalarKindOf(t);
  return s === "f32" || s === "af" || s === "f16";
}

function shapeSplat(t: Type, operand: string, operandTy: Type): string {
  // Widens a scalar operand to the vector type `t` (for helpers needing equal shapes).
  if (t.kind === "vector" && operandTy.kind === "scalar") return mslType(t) + "(" + operand + ")";
  return operand;
}

function isPackedMember(w: Writer, e: Extract<Expr, { kind: "Member" }>): boolean {
  return e.swizzle.length === 0 && e.ty !== null && e.ty.kind === "vector" && e.ty.size === 3 && isHostStruct(w, e.object.ty!);
}

function expr(w: Writer, e: Expr, lvalue: boolean): string {
  const ty = e.ty!;
  if (e.constValue !== undefined && ty.kind === "scalar") {
    return literal(e.constValue, ty.scalar);
  }
  switch (e.kind) {
    case "Lit":
      return literal(e.value, ty.kind === "scalar" ? ty.scalar : "f32");
    case "Ident":
      return identText(w, e);
    case "Unary":
      return "(" + e.op + expr(w, e.operand, false) + ")";
    case "Binary":
      return binary(w, e);
    case "Member": {
      if (e.swizzle.length > 0) {
        let names = "";
        for (let i = 0; i < e.swizzle.length; i++) names += "xyzw".charAt(e.swizzle[i]!);
        return objectText(w, e.object, lvalue) + "." + names;
      }
      const base = objectText(w, e.object, lvalue) + "." + safe(e.member);
      if (!lvalue && isPackedMember(w, e)) return mslType(ty) + "(" + base + ")";
      return base;
    }
    case "Index":
      return indexText(w, e, lvalue);
    case "Call":
      return callText(w, e);
  }
}

function objectText(w: Writer, object: Expr, lvalue: boolean): string {
  const s = expr(w, object, lvalue);
  // `(-x).y` and friends already carry parentheses; numeric literals never reach here.
  return s;
}

function identText(w: Writer, e: Extract<Expr, { kind: "Ident" }>): string {
  const s = e.sym;
  if (s === null) return safe(e.name);
  if (s.kind === "local" || s.kind === "param") return safe(s.mangled);
  if (s.kind === "global") return safe(s.decl.mangled);
  if (s.kind === "const") return safe(s.decl.name);
  return safe(e.name);
}

function indexText(w: Writer, e: Extract<Expr, { kind: "Index" }>, lvalue: boolean): string {
  const obj = objectText(w, e.object, lvalue);
  const ot = e.object.ty!;
  let count = 0;
  if (ot.kind === "array") count = ot.count;
  else if (ot.kind === "vector") count = ot.size;
  else if (ot.kind === "matrix") count = ot.cols;
  if (e.index.constValue !== undefined || count === 0) return obj + "[" + expr(w, e.index, false) + "]";
  return obj + "[metal::min(uint(" + expr(w, e.index, false) + "), " + (count - 1) + "u)]";
}

function binary(w: Writer, e: Extract<Expr, { kind: "Binary" }>): string {
  const op = e.op;
  const a = e.left;
  const b = e.right;
  const ta = a.ty!;
  const tb = b.ty!;
  const sa = expr(w, a, false);
  const sb = expr(w, b, false);
  if (op === "/" || op === "%") {
    if (isIntType(e.ty!)) {
      const t = e.ty!;
      const sc = scalarKindOf(t) as ScalarKind;
      const name = (op === "/" ? "ntwg_div_" : "ntwg_mod_") + (sc === "u32" ? "u" : "i");
      if (sc === "u32") {
        needHelper(w, name, "template <typename T> static T " + name + "(T a, T b) { return a " + op + " metal::select(b, T(1), b == T(0)); }");
      } else {
        needHelper(
          w,
          name,
          "template <typename T> static T " + name + "(T a, T b) { return a " + op + " metal::select(b, T(1), (b == T(0)) | ((a == T(-2147483647 - 1)) & (b == T(-1)))); }",
        );
      }
      return name + "(" + shapeSplat(t, sa, ta) + ", " + shapeSplat(t, sb, tb) + ")";
    }
    if (op === "%") {
      const t = e.ty!;
      return "metal::fmod(" + shapeSplat(t, sa, ta) + ", " + shapeSplat(t, sb, tb) + ")";
    }
  }
  if (op === "<<" || op === ">>") {
    return "(" + sa + " " + op + " (" + sb + " & 31u))";
  }
  return "(" + sa + " " + op + " " + sb + ")";
}

function args(w: Writer, c: CallExpr): string[] {
  const out: string[] = [];
  for (let i = 0; i < c.args.length; i++) out.push(expr(w, c.args[i]!, false));
  return out;
}

const MSL_RENAME: { wgsl: string; msl: string }[] = [
  { wgsl: "inverseSqrt", msl: "metal::rsqrt" },
  { wgsl: "round", msl: "metal::rint" },
  { wgsl: "dpdx", msl: "metal::dfdx" },
  { wgsl: "dpdxCoarse", msl: "metal::dfdx" },
  { wgsl: "dpdxFine", msl: "metal::dfdx" },
  { wgsl: "dpdy", msl: "metal::dfdy" },
  { wgsl: "dpdyCoarse", msl: "metal::dfdy" },
  { wgsl: "dpdyFine", msl: "metal::dfdy" },
  { wgsl: "fwidthCoarse", msl: "metal::fwidth" },
  { wgsl: "fwidthFine", msl: "metal::fwidth" },
];

function callText(w: Writer, c: CallExpr): string {
  const ty = c.ty!;
  const a = args(w, c);
  switch (c.callKind) {
    case "convert": {
      if (c.args.length === 0) return zeroOf(ty);
      const s = scalarKindOf(ty) as ScalarKind;
      return s === "bool" ? "bool(" + a[0] + ")" : "static_cast<" + mslType(ty) + ">(" + a[0] + ")";
    }
    case "vector":
    case "matrix":
      if (c.args.length === 0) return mslType(ty) + "(" + zeroOf(ty) + ")";
      return mslType(ty) + "(" + a.join(", ") + ")";
    case "array":
      if (c.args.length === 0) return mslType(ty) + " {}";
      return mslType(ty) + " {" + a.join(", ") + "}";
    case "struct":
      return safe((ty as StructType).name) + " {" + a.join(", ") + "}";
    case "bitcast":
      return "as_type<" + mslType(ty) + ">(" + a[0] + ")";
    case "user":
      return userCall(w, c, a);
    default:
      return builtinCall(w, c, a);
  }
}

function userCall(w: Writer, c: CallExpr, a: string[]): string {
  const fn = c.fn!;
  const all = a.slice();
  const extra = threadedGlobals(w, fn);
  for (let i = 0; i < extra.length; i++) all.push(safe(extra[i]!.mangled));
  return safe(fn.mangled) + "(" + all.join(", ") + ")";
}

function builtinCall(w: Writer, c: CallExpr, a: string[]): string {
  const name = c.name;
  for (let i = 0; i < MSL_RENAME.length; i++) {
    if (MSL_RENAME[i]!.wgsl === name) return MSL_RENAME[i]!.msl + "(" + a.join(", ") + ")";
  }
  switch (name) {
    case "radians": return "(" + a[0] + " * 0.017453292519943295)";
    case "degrees": return "(" + a[0] + " * 57.29577951308232)";
    case "all":
    case "any":
      return c.args[0]!.ty!.kind === "scalar" ? a[0]! : "metal::" + name + "(" + a[0] + ")";
    case "sign": {
      if (isFloatType(c.ty!)) return "metal::sign(" + a[0] + ")";
      needHelper(
        w,
        "ntwg_sign_i",
        "template <typename T> static T ntwg_sign_i(T x) { return metal::select(metal::select(T(0), T(-1), x < T(0)), T(1), x > T(0)); }",
      );
      return "ntwg_sign_i(" + a[0] + ")";
    }
    case "dot": {
      const vt = c.args[0]!.ty!;
      if (isIntType(vt) && vt.kind === "vector") {
        // MSL has no dot() for integer vectors.
        const vn = mslType(vt);
        const sn = scalarMsl(vt.scalar);
        const parts: string[] = [];
        const lanes = "xyzw";
        for (let i = 0; i < vt.size; i++) parts.push("a." + lanes.charAt(i) + " * b." + lanes.charAt(i));
        needHelper(w, "ntwg_dot_" + vn, "static " + sn + " ntwg_dot_" + vn + "(" + vn + " a, " + vn + " b) { return " + parts.join(" + ") + "; }");
        return "ntwg_dot_" + vn + "(" + a.join(", ") + ")";
      }
      return "metal::dot(" + a.join(", ") + ")";
    }
    case "length":
      // length(scalar) is the absolute value; MSL's length() is ambiguous on scalars.
      return c.args[0]!.ty!.kind === "scalar" ? "metal::abs(" + a[0] + ")" : "metal::length(" + a[0] + ")";
    case "select":
      return "metal::select(" + a.join(", ") + ")";
    case "textureSample": return textureSampleCall(w, c, a, false);
    case "textureSampleLevel": return textureSampleCall(w, c, a, true);
    case "textureLoad": return textureLoadCall(c, a);
    case "textureDimensions": return textureDimensionsCall(c, a);
    case "textureNumLevels": return a[0] + ".get_num_mip_levels()";
    default:
      return "metal::" + name + "(" + a.join(", ") + ")";
  }
}

function callTexture(c: CallExpr): Extract<Type, { kind: "texture" }> {
  return c.args[0]!.ty! as Extract<Type, { kind: "texture" }>;
}

function textureSampleCall(w: Writer, c: CallExpr, a: string[], level: boolean): string {
  const t = callTexture(c);
  const parts: string[] = [a[1]!, a[2]!];
  let next = 3;
  if (t.dim === "2d_array" || t.dim === "cube_array") {
    parts.push("uint(" + a[3] + ")");
    next = 4;
  }
  if (level) parts.push("metal::level(" + a[next] + ")");
  return a[0] + ".sample(" + parts.join(", ") + ")";
}

function textureLoadCall(c: CallExpr, a: string[]): string {
  const t = callTexture(c);
  const n = t.dim === "1d" ? 1 : t.dim === "3d" ? 3 : 2;
  const coord = n === 1 ? "uint(" + a[1] + ")" : "uint" + n + "(" + a[1] + ")";
  const parts: string[] = [coord];
  let next = 2;
  if (t.dim === "2d_array" || t.dim === "cube_array") {
    parts.push("uint(" + a[2] + ")");
    next = 3;
  }
  parts.push("uint(" + a[next] + ")");
  return a[0] + ".read(" + parts.join(", ") + ")";
}

function textureDimensionsCall(c: CallExpr, a: string[]): string {
  const t = callTexture(c);
  const lv = a.length > 1 ? "uint(" + a[1] + ")" : "";
  const get = (what: string) => a[0] + ".get_" + what + "(" + lv + ")";
  if (t.dim === "1d") return get("width");
  if (t.dim === "3d") return "uint3(" + get("width") + ", " + get("height") + ", " + get("depth") + ")";
  return "uint2(" + get("width") + ", " + get("height") + ")";
}

// ---- globals threaded through helper functions ----------------------------------------------

function resourceGlobals(w: Writer): GlobalVarDecl[] {
  const out: GlobalVarDecl[] = [];
  for (let i = 0; i < w.checked.globals.length; i++) {
    const g = w.checked.globals[i]!;
    if (g.group >= 0) out.push(g);
  }
  return out;
}

// The resources and private variables `fn` needs, in module declaration order.
// Private variables are locals of the entry point passed by reference to helpers.
function threadedGlobals(w: Writer, fn: FnDecl): GlobalVarDecl[] {
  const out: GlobalVarDecl[] = [];
  const all = w.checked.globals;
  for (let i = 0; i < all.length; i++) {
    const g = all[i]!;
    if ((g.group >= 0 || g.addressSpace === "private") && fn.usedGlobals.indexOf(g) >= 0) out.push(g);
  }
  return out;
}

function slotFor(w: Writer, g: GlobalVarDecl): BindingSlot {
  for (let i = 0; i < w.slots.length; i++) {
    const s = w.slots[i]!;
    if (s.group === g.group && s.binding === g.binding) return s;
  }
  return { group: g.group, binding: g.binding, buffer: 0, texture: 0, sampler: 0 };
}

function autoSlots(w: Writer, supplied: BindingSlot[]): BindingSlot[] {
  const gs = resourceGlobals(w).slice();
  gs.sort((x, y) => (x.group !== y.group ? x.group - y.group : x.binding - y.binding));
  const out: BindingSlot[] = supplied.slice();
  let buffers = 0;
  let textures = 0;
  let samplers = 0;
  for (let i = 0; i < gs.length; i++) {
    const g = gs[i]!;
    let have = false;
    for (let k = 0; k < supplied.length; k++) {
      if (supplied[k]!.group === g.group && supplied[k]!.binding === g.binding) have = true;
    }
    if (have) continue;
    const slot: BindingSlot = { group: g.group, binding: g.binding, buffer: -1, texture: -1, sampler: -1 };
    if (g.ty!.kind === "texture") slot.texture = textures++;
    else if (g.ty!.kind === "sampler") slot.sampler = samplers++;
    else slot.buffer = buffers++;
    out.push(slot);
  }
  return out;
}

function resourceKind(g: GlobalVarDecl): ResourceInfo["kind"] {
  const t = g.ty!;
  if (t.kind === "texture") return "texture";
  if (t.kind === "sampler") return t.comparison ? "comparison-sampler" : "sampler";
  return "uniform-buffer";
}

function resourceParam(w: Writer, g: GlobalVarDecl, withSlot: boolean): string {
  const t = g.ty!;
  const name = safe(g.mangled);
  if (g.addressSpace === "private") return "thread " + mslType(t) + "& " + name;
  const slot = slotFor(w, g);
  if (t.kind === "texture") return mslType(t) + " " + name + (withSlot ? " [[texture(" + slot.texture + ")]]" : "");
  if (t.kind === "sampler") return "sampler " + name + (withSlot ? " [[sampler(" + slot.sampler + ")]]" : "");
  return "constant " + mslType(t) + "& " + name + (withSlot ? " [[buffer(" + slot.buffer + ")]]" : "");
}

// ---- statements ----------------------------------------------------------------------------

function indentOf(n: number): string {
  let s = "";
  for (let i = 0; i < n; i++) s += "  ";
  return s;
}

function emit(w: Writer, depth: number, text: string): void {
  w.lines.push(indentOf(depth) + text);
}

function declText(w: Writer, s: Extract<Stmt, { kind: "Decl" }>): string {
  const sym = s.sym!;
  const name = sym.kind === "local" ? safe(sym.mangled) : safe(s.name);
  const ty = s.ty!;
  const constQual = s.declKind === "var" ? "" : "const ";
  if (s.init === null) return mslType(ty) + " " + name + " = " + zeroInit(ty);
  return constQual + mslType(ty) + " " + name + " = " + expr(w, s.init, false);
}

function inlineStmt(w: Writer, s: Stmt): string {
  switch (s.kind) {
    case "Decl":
      return declText(w, s);
    case "Assign":
      return assignText(w, s);
    case "IncDec":
      return expr(w, s.target, true) + s.op;
    case "CallStmt":
      return expr(w, s.call, false);
    default:
      return "";
  }
}

function assignText(w: Writer, s: Extract<Stmt, { kind: "Assign" }>): string {
  if (s.lhs === null) return "(void)(" + expr(w, s.rhs, false) + ")";
  const lhs = expr(w, s.lhs, true);
  const rhs = expr(w, s.rhs, false);
  if (s.op === "=") return lhs + " = " + rhs;
  const bop = s.op.slice(0, s.op.length - 1);
  const lt = s.lhs.ty!;
  if (bop === "<<" || bop === ">>") return lhs + " = " + lhs + " " + bop + " (" + rhs + " & 31u)";
  if ((bop === "/" || bop === "%") && isIntType(lt)) {
    const synth: Extract<Expr, { kind: "Binary" }> = { kind: "Binary", op: bop, left: s.lhs, right: s.rhs, pos: s.pos, ty: lt, constValue: undefined };
    return lhs + " = " + binary(w, synth);
  }
  if (bop === "%") return lhs + " = metal::fmod(" + lhs + ", " + rhs + ")";
  return lhs + " " + s.op + " " + rhs;
}

function writeBlockBody(w: Writer, stmts: Stmt[], depth: number): void {
  for (let i = 0; i < stmts.length; i++) writeStmt(w, stmts[i]!, depth);
}

function writeStmt(w: Writer, s: Stmt, depth: number): void {
  switch (s.kind) {
    case "Block":
      emit(w, depth, "{");
      writeBlockBody(w, s.stmts, depth + 1);
      emit(w, depth, "}");
      return;
    case "Decl": {
      // Abstract scalar constants have no storage: uses print their value.
      const sym = s.sym!;
      if (sym.kind === "local" && s.declKind === "const" && s.ty!.kind === "scalar" && (s.ty!.scalar === "ai" || s.ty!.scalar === "af")) return;
      emit(w, depth, declText(w, s) + ";");
      return;
    }
    case "Assign":
    case "IncDec":
    case "CallStmt":
      emit(w, depth, inlineStmt(w, s) + ";");
      return;
    case "If": {
      emit(w, depth, "if (" + expr(w, s.cond, false) + ") {");
      writeBlockBody(w, s.then.stmts, depth + 1);
      let e: Stmt | null = s.else;
      while (e !== null) {
        if (e.kind === "If") {
          emit(w, depth, "} else if (" + expr(w, e.cond, false) + ") {");
          writeBlockBody(w, e.then.stmts, depth + 1);
          e = e.else;
        } else if (e.kind === "Block") {
          emit(w, depth, "} else {");
          writeBlockBody(w, e.stmts, depth + 1);
          e = null;
        } else {
          e = null;
        }
      }
      emit(w, depth, "}");
      return;
    }
    case "For": {
      const init = s.init === null ? "" : inlineStmt(w, s.init);
      const cond = s.cond === null ? "" : expr(w, s.cond, false);
      const update = s.update === null ? "" : inlineStmt(w, s.update);
      emit(w, depth, "for (" + init + "; " + cond + "; " + update + ") {");
      writeBlockBody(w, s.body.stmts, depth + 1);
      emit(w, depth, "}");
      return;
    }
    case "While":
      emit(w, depth, "while (" + expr(w, s.cond, false) + ") {");
      writeBlockBody(w, s.body.stmts, depth + 1);
      emit(w, depth, "}");
      return;
    case "Switch": {
      emit(w, depth, "switch (" + expr(w, s.selector, false) + ") {");
      for (let i = 0; i < s.cases.length; i++) {
        const c = s.cases[i]!;
        for (let k = 0; k < c.selectors.length; k++) emit(w, depth + 1, "case " + expr(w, c.selectors[k]!, false) + ":");
        if (c.isDefault) emit(w, depth + 1, "default:");
        emit(w, depth + 1, "{");
        writeBlockBody(w, c.body.stmts, depth + 2);
        emit(w, depth + 2, "break;");
        emit(w, depth + 1, "}");
      }
      emit(w, depth, "}");
      return;
    }
    case "Break":
      emit(w, depth, "break;");
      return;
    case "Continue":
      emit(w, depth, "continue;");
      return;
    case "Discard":
      emit(w, depth, "metal::discard_fragment();");
      return;
    case "Return":
      writeReturn(w, s, depth);
      return;
  }
}

function writeReturn(w: Writer, s: Extract<Stmt, { kind: "Return" }>, depth: number): void {
  const entry = w.entry;
  if (entry === null || entry.mode === "void") {
    emit(w, depth, s.value === null ? "return;" : "return " + expr(w, s.value, false) + ";");
    return;
  }
  if (entry.mode === "single") {
    emit(w, depth, "return " + entry.outName + " {" + expr(w, s.value!, false) + "};");
    return;
  }
  emit(w, depth, "{");
  emit(w, depth + 1, "const " + mslType(entry.fn.returnTy!) + " ntwg_r = " + expr(w, s.value!, false) + ";");
  emit(w, depth + 1, entry.outName + " ntwg_o;");
  const st = entry.fn.returnTy as StructType;
  for (let i = 0; i < entry.outputs.length; i++) {
    const o = entry.outputs[i]!;
    emit(w, depth + 1, "ntwg_o." + o.field + " = ntwg_r." + safe(st.members[i]!.name) + ";");
  }
  emit(w, depth + 1, "return ntwg_o;");
  emit(w, depth, "}");
}

// ---- functions --------------------------------------------------------------------------------

function paramText(w: Writer, p: ParamDecl): string {
  const sym = p.sym!;
  const name = sym.kind === "param" ? safe(sym.mangled) : safe(p.name);
  return mslType(p.ty!) + " " + name;
}

function writeHelperFn(w: Writer, f: FnDecl): void {
  w.fn = f;
  w.entry = null;
  const params: string[] = [];
  for (let i = 0; i < f.params.length; i++) params.push(paramText(w, f.params[i]!));
  const extra = threadedGlobals(w, f);
  for (let i = 0; i < extra.length; i++) params.push(resourceParam(w, extra[i]!, false));
  const ret = f.returnTy === null ? "void" : mslType(f.returnTy);
  w.lines.push(ret + " " + safe(f.mangled) + "(" + params.join(", ") + ") {");
  writeBlockBody(w, f.body.stmts, 1);
  w.lines.push("}");
  w.lines.push("");
}

function interpAttr(interp: string, sampling: string): string {
  if (interp === "flat") return "flat";
  const kind = interp === "linear" ? "no_perspective" : "perspective";
  const samp = sampling === "centroid" ? "centroid" : sampling === "sample" ? "sample" : "center";
  return samp + "_" + kind;
}

function ioInfoOf(name: string, ty: Type, location: number, builtin: string, interpolation: string, sampling: string): IoInfo {
  return { name, type: ty, location, builtin, interpolation, sampling };
}

function builtinAttr(b: string): string {
  switch (b) {
    case "vertex_index": return "[[vertex_id]]";
    case "instance_index": return "[[instance_id]]";
    case "position": return "[[position]]";
    case "front_facing": return "[[front_facing]]";
    case "sample_index": return "[[sample_id]]";
    case "sample_mask": return "[[sample_mask]]";
    case "frag_depth": return "[[depth(any)]]";
    default: return "";
  }
}

function writeEntryPoint(w: Writer, f: FnDecl, infos: EntryPointInfo[]): void {
  w.fn = f;
  const stage = f.stage as "vertex" | "fragment";
  const ep = safe(f.mangled);
  const inName = "ntwg_" + f.mangled + "_in";
  const outName = "ntwg_" + f.mangled + "_out";

  interface InVar {
    // local variable the WGSL parameter becomes, or "" for struct members
    source: string;
    info: IoInfo;
    // generated stage-in member name or builtin parameter name
    field: string;
  }
  const stageIn: InVar[] = [];
  const builtinParams: InVar[] = [];
  const locals: string[] = [];
  const inputInfos: IoInfo[] = [];

  function addInput(name: string, ty: Type, location: number, builtin: string, interp: string, samp: string): InVar {
    const info = ioInfoOf(name, ty, location, builtin, interp, samp);
    inputInfos.push(info);
    if (location >= 0) {
      const v: InVar = { source: "ntwg_in." + safe(name) + "_" + location, info, field: safe(name) + "_" + location };
      stageIn.push(v);
      return v;
    }
    const v: InVar = { source: "ntwg_b_" + builtin, info, field: "ntwg_b_" + builtin };
    builtinParams.push(v);
    return v;
  }

  for (let i = 0; i < f.params.length; i++) {
    const p = f.params[i]!;
    const sym = p.sym!;
    const local = sym.kind === "param" ? safe(sym.mangled) : safe(p.name);
    const pty = p.ty!;
    let direct = false;
    let loc = -1;
    let bi = "";
    let interp = "";
    let samp = "";
    for (let k = 0; k < p.attrs.length; k++) {
      const a = p.attrs[k]!;
      if (a.name === "location") loc = a.args[0]!.constValue as number;
      else if (a.name === "builtin") bi = (a.args[0] as Extract<Expr, { kind: "Ident" }>).name;
      else if (a.name === "interpolate") {
        interp = (a.args[0] as Extract<Expr, { kind: "Ident" }>).name;
        if (a.args.length > 1) samp = (a.args[1] as Extract<Expr, { kind: "Ident" }>).name;
      }
    }
    direct = loc >= 0 || bi !== "";
    if (direct) {
      const v = addInput(p.name, pty, loc, bi, interp, samp);
      locals.push("  " + mslType(pty) + " " + local + " = " + v.source + ";");
    } else {
      const st = pty as StructType;
      const parts: string[] = [];
      for (let k = 0; k < st.members.length; k++) {
        const m = st.members[k]!;
        const v = addInput(m.name, m.ty, m.location, m.builtin, m.interpolation, m.sampling);
        parts.push(v.source);
      }
      locals.push("  " + mslType(pty) + " " + local + " = " + mslType(pty) + " {" + parts.join(", ") + "};");
    }
  }

  // outputs
  const outputs: IoAttr[] = [];
  const outputInfos: IoInfo[] = [];
  let mode: EntryState["mode"] = "void";
  if (f.returnTy !== null) {
    let loc = -1;
    let bi = "";
    let interp = "";
    let samp = "";
    for (let k = 0; k < f.returnAttrs.length; k++) {
      const a = f.returnAttrs[k]!;
      if (a.name === "location") loc = a.args[0]!.constValue as number;
      else if (a.name === "builtin") bi = (a.args[0] as Extract<Expr, { kind: "Ident" }>).name;
      else if (a.name === "interpolate") {
        interp = (a.args[0] as Extract<Expr, { kind: "Ident" }>).name;
        if (a.args.length > 1) samp = (a.args[1] as Extract<Expr, { kind: "Ident" }>).name;
      }
    }
    if (loc >= 0 || bi !== "") {
      mode = "single";
      const info = ioInfoOf("result", f.returnTy, loc, bi, interp, samp);
      outputInfos.push(info);
      outputs.push({ field: "ntwg_result", info });
    } else {
      mode = "struct";
      const st = f.returnTy as StructType;
      for (let k = 0; k < st.members.length; k++) {
        const m = st.members[k]!;
        const info = ioInfoOf(m.name, m.ty, m.location, m.builtin, m.interpolation, m.sampling);
        outputInfos.push(info);
        outputs.push({ field: safe(m.name) + "_o", info });
      }
    }
  }

  // stage-in struct
  if (stageIn.length > 0) {
    w.lines.push("struct " + inName + " {");
    for (let i = 0; i < stageIn.length; i++) {
      const v = stageIn[i]!;
      let attr: string;
      if (stage === "vertex") attr = "[[attribute(" + v.info.location + ")]]";
      else attr = "[[user(loc" + v.info.location + "), " + interpAttr(v.info.interpolation, v.info.sampling) + "]]";
      w.lines.push("  " + mslType(v.info.type) + " " + v.field + " " + attr + ";");
    }
    w.lines.push("};");
  }
  // stage-out struct
  if (outputs.length > 0) {
    w.lines.push("struct " + outName + " {");
    for (let i = 0; i < outputs.length; i++) {
      const o = outputs[i]!;
      let attr: string;
      if (o.info.builtin !== "") attr = builtinAttr(o.info.builtin);
      else if (stage === "vertex") attr = "[[user(loc" + o.info.location + "), " + interpAttr(o.info.interpolation, o.info.sampling) + "]]";
      else attr = "[[color(" + o.info.location + ")]]";
      w.lines.push("  " + mslType(o.info.type) + " " + o.field + " " + attr + ";");
    }
    w.lines.push("};");
  }

  // resources
  const used = threadedGlobals(w, f);
  const params: string[] = [];
  if (stageIn.length > 0) params.push(inName + " ntwg_in [[stage_in]]");
  for (let i = 0; i < builtinParams.length; i++) {
    const v = builtinParams[i]!;
    params.push(mslType(v.info.type) + " " + v.field + " " + builtinAttr(v.info.builtin));
  }
  const resources: ResourceInfo[] = [];
  const privateLocals: string[] = [];
  for (let i = 0; i < used.length; i++) {
    const g = used[i]!;
    if (g.addressSpace === "private") {
      const init = g.init !== null ? expr(w, g.init, false) : zeroInit(g.ty!);
      privateLocals.push("  " + mslType(g.ty!) + " " + safe(g.mangled) + " = " + init + ";");
      continue;
    }
    params.push(resourceParam(w, g, true));
    const slot = slotFor(w, g);
    const kind = resourceKind(g);
    resources.push({
      name: g.name,
      group: g.group,
      binding: g.binding,
      kind,
      type: g.ty!,
      slot: kind === "texture" ? slot.texture : kind === "uniform-buffer" ? slot.buffer : slot.sampler,
      byteSize: kind === "uniform-buffer" ? wgslSizeOf(g.ty!) : 0,
    });
  }

  const retType = outputs.length > 0 ? outName : "void";
  w.lines.push(stage + " " + retType + " " + ep + "(" + params.join(", ") + ") {");
  // the stage-in struct is referenced as `inName.field`; rename the parameter accordingly
  for (let i = 0; i < privateLocals.length; i++) w.lines.push(privateLocals[i]!);
  for (let i = 0; i < locals.length; i++) w.lines.push(locals[i]!);
  w.entry = { fn: f, outName, mode, outputs };
  writeBlockBody(w, f.body.stmts, 1);
  if (mode === "single" || mode === "struct") {
    // every path returns; keep the compiler quiet about a missing trailing return
  }
  w.lines.push("}");
  w.lines.push("");
  w.entry = null;

  infos.push({ name: f.name, targetName: ep, stage, inputs: inputInfos, outputs: outputInfos, resources });
}

// ---- module -------------------------------------------------------------------------------------

function orderedFns(w: Writer): FnDecl[] {
  const out: FnDecl[] = [];
  const visit = (f: FnDecl): void => {
    if (out.indexOf(f) >= 0) return;
    for (let i = 0; i < f.calls.length; i++) visit(f.calls[i]!);
    out.push(f);
  };
  for (let i = 0; i < w.checked.fns.length; i++) visit(w.checked.fns[i]!);
  return out;
}

function referencedConsts(e: Expr, out: string[]): void {
  switch (e.kind) {
    case "Ident":
      if (e.sym !== null && e.sym.kind === "const") out.push(e.sym.decl.name);
      return;
    case "Unary": referencedConsts(e.operand, out); return;
    case "Binary": referencedConsts(e.left, out); referencedConsts(e.right, out); return;
    case "Member": referencedConsts(e.object, out); return;
    case "Index": referencedConsts(e.object, out); referencedConsts(e.index, out); return;
    case "Call":
      for (let i = 0; i < e.args.length; i++) referencedConsts(e.args[i]!, out);
      return;
    default: return;
  }
}

export function writeMsl(checked: CheckedModule, options?: MslOptions): MslResult {
  const w: Writer = {
    checked,
    diags: [],
    lines: [],
    helpers: [],
    helperSources: [],
    slots: [],
    hostStructs: [],
    entry: null,
    fn: null,
  };
  for (let i = 0; i < checked.diagnostics.length; i++) {
    if (checked.diagnostics[i]!.severity === "error") {
      return { ok: false, code: "", entryPoints: [], diagnostics: checked.diagnostics };
    }
  }
  w.slots = autoSlots(w, options !== undefined && options.bindings !== undefined ? options.bindings : []);
  for (let i = 0; i < checked.globals.length; i++) {
    const g = checked.globals[i]!;
    if (g.addressSpace === "uniform") collectHostStructs(g.ty!, w.hostStructs);
  }

  const header: string[] = ["#include <metal_stdlib>", "using namespace metal;", ""];

  // structs: dependencies first (collectHostStructs emits inner structs before outer ones)
  const structOrder: StructType[] = [];
  const addStruct = (t: Type): void => {
    if (t.kind === "struct") {
      for (let i = 0; i < t.members.length; i++) addStruct(t.members[i]!.ty);
      if (structOrder.indexOf(t) < 0) structOrder.push(t);
    } else if (t.kind === "array") {
      addStruct(t.elem);
    }
  };
  for (let i = 0; i < checked.structs.length; i++) addStruct(checked.structs[i]!.ty!);
  for (let i = 0; i < structOrder.length; i++) {
    writeStructDecl(w, structOrder[i]!, isHostStruct(w, structOrder[i]!));
    w.lines.push("");
  }

  // module-scope constants (abstract scalars are inlined at their uses)
  const emitted: string[] = [];
  const emitConst = (name: string): void => {
    if (emitted.indexOf(name) >= 0) return;
    for (let i = 0; i < checked.consts.length; i++) {
      const c = checked.consts[i]!;
      if (c.name !== name) continue;
      emitted.push(name);
      const deps: string[] = [];
      referencedConsts(c.init, deps);
      for (let k = 0; k < deps.length; k++) emitConst(deps[k]!);
      const ty = c.ty!;
      if (ty.kind === "scalar" && (ty.scalar === "ai" || ty.scalar === "af")) return;
      w.lines.push("constant " + mslType(ty) + " " + safe(c.name) + " = " + expr(w, c.init, false) + ";");
    }
  };
  for (let i = 0; i < checked.consts.length; i++) emitConst(checked.consts[i]!.name);
  if (checked.consts.length > 0) w.lines.push("");

  const fns = orderedFns(w);
  for (let i = 0; i < fns.length; i++) {
    if (fns[i]!.stage === "") writeHelperFn(w, fns[i]!);
  }
  const infos: EntryPointInfo[] = [];
  for (let i = 0; i < fns.length; i++) {
    if (fns[i]!.stage !== "") writeEntryPoint(w, fns[i]!, infos);
  }

  let code = header.join("\n");
  if (w.helperSources.length > 0) code += w.helperSources.join("\n") + "\n\n";
  code += w.lines.join("\n");
  let ok = true;
  for (let i = 0; i < w.diags.length; i++) if (w.diags[i]!.severity === "error") ok = false;
  return { ok, code, entryPoints: infos, diagnostics: w.diags };
}

export { typeEquals, typeToString };
export type { StructDecl };
