// WGSL semantic analysis: name resolution, typing (with abstract numerics),
// constant folding, entry-point validation, call-graph facts.
//
// The result annotates the syntax tree in place and reports diagnostics; the
// writers trust it. Known gaps (documented in WEBGPU_BACKEND.md): no uniformity
// analysis for derivatives/textureSample, no `loop`, no `override`, no f16.
import type { Diagnostic } from "./diagnostic.ts";
import { symConst, symGlobal, symLocal, symParam } from "./ast.ts";
import type {
  AliasDecl,
  Attr,
  BinaryExpr,
  BlockStmt,
  CallExpr,
  ConstDecl,
  Decl,
  Expr,
  FnDecl,
  GlobalVarDecl,
  IdentExpr,
  ModuleAst,
  ParamDecl,
  Stmt,
  StructDecl,
  Sym,
  TemplateArg,
  TypeExpr,
} from "./ast.ts";
import {
  checkBuiltin,
  checkConstructor,
  BUILTIN_FRAGMENT_ONLY,
  BUILTIN_NONE,
} from "./builtins.ts";
import type { CtorTarget } from "./builtins.ts";
import {
  concretizeDefault,
  convertExpr,
  convertValue,
  foldBinary,
  foldUnary,
  pushError,
  scalarFits,
  unifyScalar,
} from "./coerce.ts";
import {
  arrayType,
  samplerType,
  textureTypeOf,
  TY_AF,
  TY_AI,
  TY_BOOL,
  TY_F32,
  TY_I32,
  TY_U32,
  TY_VOID,
  alignOf,
  arrayStride,
  isAbstractType,
  isConstructible,
  isHostShareable,
  isFloatScalar,
  isIntScalar,
  matrixType,
  roundUp,
  scalarKindOf,
  scalarType,
  wgslSizeOf,
  typeEquals,
  typeToString,
  vectorType,
  withScalar,
} from "./types.ts";
import type { ScalarKind, StructMemberInfo, StructType, Type } from "./types.ts";

export interface CheckedModule {
  ast: ModuleAst;
  diagnostics: Diagnostic[];
  structs: StructDecl[];
  consts: ConstDecl[];
  globals: GlobalVarDecl[];
  fns: FnDecl[];
  entryPoints: FnDecl[];
}

interface Scope {
  names: string[];
  syms: Sym[];
}

interface AliasMemo {
  decl: AliasDecl;
  ty: Type | null;
  resolving: boolean;
}

interface Ctx {
  diags: Diagnostic[];
  decls: Decl[];
  aliases: AliasMemo[];
  structResolving: StructDecl[];
  scopes: Scope[];
  fn: FnDecl | null;
  loopDepth: number;
  switchDepth: number;
  fnNames: string[];
  counter: number;
}

function err(ctx: Ctx, at: { pos: { line: number; col: number } } | { line: number; col: number }, message: string): void {
  const p = "pos" in at ? at.pos : at;
  pushError(ctx.diags, p.line, p.col, message);
}

function declName(d: Decl): string {
  return d.name;
}

function findDecl(ctx: Ctx, name: string): Decl | null {
  for (let i = 0; i < ctx.decls.length; i++) {
    if (declName(ctx.decls[i]!) === name) return ctx.decls[i]!;
  }
  return null;
}

// ---- scopes --------------------------------------------------------------------

function pushScope(ctx: Ctx): void {
  ctx.scopes.push({ names: [], syms: [] });
}

function popScope(ctx: Ctx): void {
  ctx.scopes.pop();
}

function lookupLocal(ctx: Ctx, name: string): Sym | null {
  for (let i = ctx.scopes.length - 1; i >= 0; i--) {
    const s = ctx.scopes[i]!;
    for (let k = 0; k < s.names.length; k++) {
      if (s.names[k] === name) return s.syms[k]!;
    }
  }
  return null;
}

function declareLocal(ctx: Ctx, name: string, sym: Sym, pos: { line: number; col: number }): void {
  const top = ctx.scopes[ctx.scopes.length - 1]!;
  for (let k = 0; k < top.names.length; k++) {
    if (top.names[k] === name) {
      err(ctx, pos, "redeclaration of '" + name + "'");
      return;
    }
  }
  top.names.push(name);
  top.syms.push(sym);
}

function uniqueLocalName(ctx: Ctx, name: string): string {
  let candidate = name;
  while (ctx.fnNames.indexOf(candidate) >= 0 || findDecl(ctx, candidate) !== null) {
    ctx.counter++;
    candidate = name + "_" + ctx.counter;
  }
  ctx.fnNames.push(candidate);
  return candidate;
}

// ---- constants and attributes ---------------------------------------------------

function evalConstInt(ctx: Ctx, e: Expr): number | null {
  checkExpr(ctx, e);
  const t = e.ty!;
  if (t.kind === "scalar" && (t.scalar === "ai" || t.scalar === "i32" || t.scalar === "u32") && e.constValue !== undefined) {
    return e.constValue;
  }
  err(ctx, e, "expected a constant integer expression");
  return null;
}

function attrIntArg(ctx: Ctx, a: Attr): number | null {
  if (a.args.length !== 1) {
    err(ctx, a, "'@" + a.name + "' takes one argument");
    return null;
  }
  const v = evalConstInt(ctx, a.args[0]!);
  if (v !== null && v < 0) {
    err(ctx, a, "'@" + a.name + "' must not be negative");
    return null;
  }
  return v;
}

function attrIdentArg(ctx: Ctx, a: Attr, index: number): string {
  const arg = a.args[index];
  if (arg === undefined || arg.kind !== "Ident") {
    err(ctx, a, "'@" + a.name + "' expects an identifier argument");
    return "";
  }
  return arg.name;
}

const BUILTIN_VALUES = [
  "vertex_index", "instance_index", "position", "front_facing", "frag_depth", "sample_index", "sample_mask",
  "local_invocation_id", "local_invocation_index", "global_invocation_id", "workgroup_id", "num_workgroups",
];

interface IoAttrs {
  location: number;
  builtin: string;
  interpolation: string;
  sampling: string;
}

function parseIoAttrs(ctx: Ctx, attrs: Attr[]): IoAttrs {
  const io: IoAttrs = { location: -1, builtin: "", interpolation: "", sampling: "" };
  for (let i = 0; i < attrs.length; i++) {
    const a = attrs[i]!;
    if (a.name === "location") {
      const v = attrIntArg(ctx, a);
      if (v !== null) io.location = v;
    } else if (a.name === "builtin") {
      const name = attrIdentArg(ctx, a, 0);
      if (name !== "" && BUILTIN_VALUES.indexOf(name) < 0) err(ctx, a, "unknown builtin '" + name + "'");
      io.builtin = name;
    } else if (a.name === "interpolate") {
      io.interpolation = attrIdentArg(ctx, a, 0);
      if (io.interpolation !== "flat" && io.interpolation !== "perspective" && io.interpolation !== "linear") {
        err(ctx, a, "unknown interpolation type '" + io.interpolation + "'");
      }
      if (a.args.length > 1) {
        io.sampling = attrIdentArg(ctx, a, 1);
        if (io.sampling !== "center" && io.sampling !== "centroid" && io.sampling !== "sample" && io.sampling !== "first" && io.sampling !== "either") {
          err(ctx, a, "unknown interpolation sampling '" + io.sampling + "'");
        }
      }
    } else if (a.name === "invariant") {
      // accepted; the writers emit nothing for it yet
    } else {
      err(ctx, a, "attribute '@" + a.name + "' is not allowed here");
    }
  }
  return io;
}

// ---- types ------------------------------------------------------------------------

function templateType(ctx: Ctx, arg: TemplateArg | undefined, owner: TypeExpr): Type | null {
  if (arg === undefined) {
    err(ctx, owner.pos, "'" + owner.name + "' needs a template argument");
    return null;
  }
  if (!arg.isType) {
    err(ctx, arg.expr, "expected a type");
    return null;
  }
  return resolveType(ctx, arg.type);
}

function templateInt(ctx: Ctx, arg: TemplateArg): number | null {
  if (arg.isType) {
    const ident: IdentExpr = { kind: "Ident", name: arg.type.name, sym: null, pos: arg.type.pos, ty: null, constValue: undefined };
    return evalConstInt(ctx, ident);
  }
  return evalConstInt(ctx, arg.expr);
}

function scalarOfName(name: string): ScalarKind | "" {
  if (name === "bool" || name === "i32" || name === "u32" || name === "f32") return name;
  return "";
}

function suffixScalar(c: string): ScalarKind | "" {
  if (c === "f") return "f32";
  if (c === "i") return "i32";
  if (c === "u") return "u32";
  return "";
}

function wgslDigitValue(c: string): number {
  const v = c.charCodeAt(0) - 48;
  return v >= 0 && v <= 9 ? v : -1;
}

function matDims(name: string): { cols: number; rows: number; suffix: string } | null {
  if (name.length < 6 || name.slice(0, 3) !== "mat" || name.charAt(4) !== "x") return null;
  const cols = wgslDigitValue(name.charAt(3));
  const rows = wgslDigitValue(name.charAt(5));
  if (cols < 2 || cols > 4 || rows < 2 || rows > 4) return null;
  const suffix = name.slice(6);
  if (suffix !== "" && suffix !== "f" && suffix !== "h") return null;
  return { cols, rows, suffix };
}

function vecDims(name: string): { size: number; suffix: string } | null {
  if (name.length < 4 || name.slice(0, 3) !== "vec") return null;
  const size = wgslDigitValue(name.charAt(3));
  if (size < 2 || size > 4) return null;
  const suffix = name.slice(4);
  if (suffix !== "" && suffix !== "f" && suffix !== "i" && suffix !== "u" && suffix !== "h") return null;
  return { size, suffix };
}

function structType(ctx: Ctx, d: StructDecl): Type | null {
  if (d.ty !== null) return d.ty;
  if (ctx.structResolving.indexOf(d) >= 0) {
    err(ctx, d.pos, "struct '" + d.name + "' contains itself");
    return null;
  }
  ctx.structResolving.push(d);
  const members: StructMemberInfo[] = [];
  let offset = 0;
  let structAlign = 1;
  let failed = false;
  for (let i = 0; i < d.members.length; i++) {
    const m = d.members[i]!;
    for (let k = 0; k < i; k++) {
      if (d.members[k]!.name === m.name) err(ctx, m.pos, "duplicate member '" + m.name + "'");
    }
    const ty = resolveType(ctx, m.typeExpr);
    if (ty === null) {
      failed = true;
      continue;
    }
    if (ty.kind === "texture" || ty.kind === "sampler" || ty.kind === "void") {
      err(ctx, m.pos, "struct members cannot have type '" + typeToString(ty) + "'");
      failed = true;
      continue;
    }
    if (ty.kind === "array" && ty.count === 0 && i !== d.members.length - 1) {
      err(ctx, m.pos, "only the last member can be a runtime-sized array");
    }
    let align = alignOf(ty);
    let size = wgslSizeOf(ty);
    const ioAttrs: Attr[] = [];
    for (let k = 0; k < m.attrs.length; k++) {
      const a = m.attrs[k]!;
      if (a.name === "align") {
        const v = attrIntArg(ctx, a);
        if (v !== null) align = v;
      } else if (a.name === "size") {
        const v = attrIntArg(ctx, a);
        if (v !== null) size = v;
      } else {
        ioAttrs.push(a);
      }
    }
    const io = parseIoAttrs(ctx, ioAttrs);
    offset = roundUp(align, offset);
    members.push({
      name: m.name,
      ty,
      offset,
      size,
      align,
      location: io.location,
      builtin: io.builtin,
      interpolation: io.interpolation,
      sampling: io.sampling,
    });
    offset += size;
    if (align > structAlign) structAlign = align;
  }
  ctx.structResolving.pop();
  if (failed) return null;
  const st: StructType = {
    kind: "struct",
    name: d.name,
    members,
    size: roundUp(structAlign, offset),
    align: structAlign,
  };
  d.ty = st;
  return st;
}

function aliasType(ctx: Ctx, d: AliasDecl): Type | null {
  let memo: AliasMemo | null = null;
  for (let i = 0; i < ctx.aliases.length; i++) {
    if (ctx.aliases[i]!.decl === d) memo = ctx.aliases[i]!;
  }
  if (memo === null) {
    memo = { decl: d, ty: null, resolving: false };
    ctx.aliases.push(memo);
  }
  if (memo.ty !== null) return memo.ty;
  if (memo.resolving) {
    err(ctx, d.pos, "alias '" + d.name + "' refers to itself");
    return null;
  }
  memo.resolving = true;
  memo.ty = resolveType(ctx, d.typeExpr);
  memo.resolving = false;
  return memo.ty;
}

function resolveType(ctx: Ctx, te: TypeExpr): Type | null {
  const decl = findDecl(ctx, te.name);
  if (decl !== null) {
    if (decl.kind === "Struct") return structType(ctx, decl);
    if (decl.kind === "Alias") return aliasType(ctx, decl);
    err(ctx, te.pos, "'" + te.name + "' is not a type");
    return null;
  }
  const name = te.name;
  const plain = scalarOfName(name);
  if (plain !== "") {
    if (te.hasTemplate) err(ctx, te.pos, "'" + name + "' takes no template arguments");
    return scalarType(plain);
  }
  if (name === "f16") {
    err(ctx, te.pos, "f16 is not supported yet");
    return null;
  }
  const v = vecDims(name);
  if (v !== null) {
    if (v.suffix === "h") {
      err(ctx, te.pos, "f16 is not supported yet");
      return null;
    }
    if (v.suffix !== "") return vectorType(v.size, suffixScalar(v.suffix) as ScalarKind);
    const elem = templateType(ctx, te.args[0], te);
    if (elem === null) return null;
    if (elem.kind !== "scalar" || elem.scalar === "ai" || elem.scalar === "af") {
      err(ctx, te.pos, "vector element must be bool, i32, u32 or f32");
      return null;
    }
    return vectorType(v.size, elem.scalar);
  }
  const m = matDims(name);
  if (m !== null) {
    if (m.suffix === "h") {
      err(ctx, te.pos, "f16 is not supported yet");
      return null;
    }
    if (m.suffix === "f") return matrixType(m.cols, m.rows, "f32");
    const elem = templateType(ctx, te.args[0], te);
    if (elem === null) return null;
    if (elem.kind !== "scalar" || elem.scalar !== "f32") {
      err(ctx, te.pos, "matrix element must be f32");
      return null;
    }
    return matrixType(m.cols, m.rows, "f32");
  }
  if (name === "array") {
    const elem = templateType(ctx, te.args[0], te);
    if (elem === null) return null;
    if (elem.kind === "texture" || elem.kind === "sampler" || elem.kind === "void") {
      err(ctx, te.pos, "array element cannot be '" + typeToString(elem) + "'");
      return null;
    }
    let count = 0;
    if (te.args.length > 1) {
      const c = templateInt(ctx, te.args[1]!);
      if (c === null) return null;
      if (c < 1) {
        err(ctx, te.pos, "array size must be at least 1");
        return null;
      }
      count = c;
    }
    return arrayType(elem, count);
  }
  if (name === "sampler" || name === "sampler_comparison") {
    return samplerType(name === "sampler_comparison");
  }
  if (name.slice(0, 8) === "texture_") return resolveTextureType(ctx, te);
  if (name === "ptr" || name === "atomic") {
    err(ctx, te.pos, "'" + name + "' types are not supported yet");
    return null;
  }
  err(ctx, te.pos, "unknown type '" + name + "'");
  return null;
}

function resolveTextureType(ctx: Ctx, te: TypeExpr): Type | null {
  const name = te.name;
  const depthDims: { n: string; d: string }[] = [
    { n: "texture_depth_2d", d: "2d" },
    { n: "texture_depth_2d_array", d: "2d_array" },
    { n: "texture_depth_cube", d: "cube" },
    { n: "texture_depth_cube_array", d: "cube_array" },
    { n: "texture_depth_multisampled_2d", d: "2d" },
  ];
  for (let i = 0; i < depthDims.length; i++) {
    if (depthDims[i]!.n === name) {
      return textureTypeOf(depthDims[i]!.d, "f32", true, name === "texture_depth_multisampled_2d", "", "");
    }
  }
  const sampledDims: { n: string; d: string; ms: boolean }[] = [
    { n: "texture_1d", d: "1d", ms: false },
    { n: "texture_2d", d: "2d", ms: false },
    { n: "texture_2d_array", d: "2d_array", ms: false },
    { n: "texture_3d", d: "3d", ms: false },
    { n: "texture_cube", d: "cube", ms: false },
    { n: "texture_cube_array", d: "cube_array", ms: false },
    { n: "texture_multisampled_2d", d: "2d", ms: true },
  ];
  for (let i = 0; i < sampledDims.length; i++) {
    if (sampledDims[i]!.n === name) {
      const elem = templateType(ctx, te.args[0], te);
      if (elem === null) return null;
      if (elem.kind !== "scalar" || (elem.scalar !== "f32" && elem.scalar !== "i32" && elem.scalar !== "u32")) {
        err(ctx, te.pos, "texture sampled type must be f32, i32 or u32");
        return null;
      }
      return textureTypeOf(sampledDims[i]!.d, elem.scalar, false, sampledDims[i]!.ms, "", "");
    }
  }
  const storageDims: { n: string; d: string }[] = [
    { n: "texture_storage_1d", d: "1d" },
    { n: "texture_storage_2d", d: "2d" },
    { n: "texture_storage_2d_array", d: "2d_array" },
    { n: "texture_storage_3d", d: "3d" },
  ];
  for (let i = 0; i < storageDims.length; i++) {
    if (storageDims[i]!.n === name) {
      const fmt = te.args[0];
      const acc = te.args[1];
      if (fmt === undefined || !fmt.isType || acc === undefined || !acc.isType) {
        err(ctx, te.pos, "'" + name + "' needs a texel format and an access mode");
        return null;
      }
      return textureTypeOf(storageDims[i]!.d, "f32", false, false, fmt.type.name, acc.type.name);
    }
  }
  err(ctx, te.pos, "unknown type '" + name + "'");
  return null;
}

// ---- constructors ------------------------------------------------------------------

function emptyTarget(kind: CtorTarget["kind"]): CtorTarget {
  return { kind, scalar: "", size: 0, cols: 0, rows: 0, elem: null, count: 0, struct: null };
}

function ctorTargetFromType(t: Type): CtorTarget | null {
  const target = emptyTarget("scalar");
  if (t.kind === "scalar") {
    target.scalar = t.scalar;
    return target;
  }
  if (t.kind === "vector") {
    target.kind = "vector";
    target.size = t.size;
    target.scalar = t.scalar;
    return target;
  }
  if (t.kind === "matrix") {
    target.kind = "matrix";
    target.cols = t.cols;
    target.rows = t.rows;
    target.scalar = t.scalar;
    return target;
  }
  if (t.kind === "array") {
    target.kind = "array";
    target.elem = t.elem;
    target.count = t.count;
    return target;
  }
  if (t.kind === "struct") {
    target.kind = "struct";
    target.struct = t;
    return target;
  }
  return null;
}

// "none" when the call is not a constructor; null after an error.
function ctorTarget(ctx: Ctx, call: CallExpr): CtorTarget | null | "none" {
  const decl = findDecl(ctx, call.name);
  if (decl !== null) {
    if (decl.kind === "Struct") {
      const t = structType(ctx, decl);
      return t === null ? null : ctorTargetFromType(t);
    }
    if (decl.kind === "Alias") {
      const t = aliasType(ctx, decl);
      return t === null ? null : ctorTargetFromType(t);
    }
    return "none";
  }
  const name = call.name;
  const plain = scalarOfName(name);
  if (plain !== "") {
    const t = emptyTarget("scalar");
    t.scalar = plain;
    return t;
  }
  if (name === "f16") {
    err(ctx, call, "f16 is not supported yet");
    return null;
  }
  const v = vecDims(name);
  if (v !== null) {
    if (v.suffix === "h") {
      err(ctx, call, "f16 is not supported yet");
      return null;
    }
    const t = emptyTarget("vector");
    t.size = v.size;
    if (v.suffix !== "") {
      t.scalar = suffixScalar(v.suffix);
    } else if (call.template !== null) {
      const elem = templateType(ctx, call.template[0], { name, args: call.template, hasTemplate: true, pos: call.pos });
      if (elem === null) return null;
      if (elem.kind !== "scalar" || elem.scalar === "ai" || elem.scalar === "af") {
        err(ctx, call, "vector element must be bool, i32, u32 or f32");
        return null;
      }
      t.scalar = elem.scalar;
    }
    return t;
  }
  const m = matDims(name);
  if (m !== null) {
    if (m.suffix === "h") {
      err(ctx, call, "f16 is not supported yet");
      return null;
    }
    const t = emptyTarget("matrix");
    t.cols = m.cols;
    t.rows = m.rows;
    if (m.suffix === "f") t.scalar = "f32";
    else if (call.template !== null) {
      const elem = templateType(ctx, call.template[0], { name, args: call.template, hasTemplate: true, pos: call.pos });
      if (elem === null) return null;
      if (elem.kind !== "scalar" || elem.scalar !== "f32") {
        err(ctx, call, "matrix element must be f32");
        return null;
      }
      t.scalar = "f32";
    }
    return t;
  }
  if (name === "array") {
    const t = emptyTarget("array");
    if (call.template !== null) {
      const elem = templateType(ctx, call.template[0], { name, args: call.template, hasTemplate: true, pos: call.pos });
      if (elem === null) return null;
      t.elem = elem;
      if (call.template.length > 1) {
        const c = templateInt(ctx, call.template[1]!);
        if (c === null) return null;
        t.count = c;
      }
    }
    return t;
  }
  return "none";
}

// ---- expressions ----------------------------------------------------------------------

function isBoolScalar(t: Type): boolean {
  return t.kind === "scalar" && t.scalar === "bool";
}

function isNumericShape(t: Type): boolean {
  return (t.kind === "scalar" || t.kind === "vector" || t.kind === "matrix") && t.scalar !== "bool";
}

function checkExpr(ctx: Ctx, e: Expr): void {
  switch (e.kind) {
    case "Lit": return checkLit(ctx, e);
    case "Ident": return checkIdent(ctx, e);
    case "Call": return checkCall(ctx, e);
    case "Unary": return checkUnary(ctx, e);
    case "Binary":
      checkExpr(ctx, e.left);
      checkExpr(ctx, e.right);
      return typeBinary(ctx, e);
    case "Member": return checkMember(ctx, e);
    case "Index": return checkIndex(ctx, e);
  }
}

function checkLit(ctx: Ctx, e: Extract<Expr, { kind: "Lit" }>): void {
  e.constValue = e.value;
  if (e.litKind === "bool") {
    e.ty = TY_BOOL;
    return;
  }
  if (e.litKind === "int") {
    if (e.suffix === "i" || e.suffix === "u") {
      const s: ScalarKind = e.suffix === "i" ? "i32" : "u32";
      const v = convertValue(e.value, "ai", s);
      if (v === null) err(ctx, e, "value " + e.value + " cannot be represented as '" + s + "'");
      e.ty = scalarType(s);
      return;
    }
    if (e.value > 9223372036854775807) err(ctx, e, "integer literal is too large");
    e.ty = TY_AI;
    return;
  }
  if (e.suffix === "h") {
    err(ctx, e, "f16 is not supported yet");
    e.ty = TY_F32;
    return;
  }
  if (e.suffix === "f") {
    const v = convertValue(e.value, "af", "f32");
    if (v === null) err(ctx, e, "value " + e.value + " cannot be represented as 'f32'");
    else e.constValue = v;
    e.ty = TY_F32;
    return;
  }
  if (!isFinite(e.value)) err(ctx, e, "float literal is too large");
  e.ty = TY_AF;
}

function noteGlobalUse(ctx: Ctx, g: GlobalVarDecl): void {
  if (ctx.fn !== null && ctx.fn.usedGlobals.indexOf(g) < 0) ctx.fn.usedGlobals.push(g);
}

function checkIdent(ctx: Ctx, e: IdentExpr): void {
  e.ty = TY_I32;
  const local = lookupLocal(ctx, e.name);
  if (local !== null) {
    e.sym = local;
    if (local.kind === "local") {
      e.ty = local.ty;
      e.constValue = local.constValue;
    } else if (local.kind === "param") {
      e.ty = local.ty;
    }
    return;
  }
  const d = findDecl(ctx, e.name);
  if (d === null) {
    err(ctx, e, "unresolved identifier '" + e.name + "'");
    return;
  }
  if (d.kind === "Const") {
    ensureConst(ctx, d);
    e.sym = symConst(d);
    if (d.ty !== null) e.ty = d.ty;
    e.constValue = d.constValue;
    return;
  }
  if (d.kind === "GlobalVar") {
    e.sym = symGlobal(d);
    if (d.ty !== null) e.ty = d.ty;
    noteGlobalUse(ctx, d);
    return;
  }
  if (d.kind === "Fn") {
    err(ctx, e, "'" + e.name + "' is a function, not a value");
    return;
  }
  err(ctx, e, "'" + e.name + "' is a type, not a value");
}

function checkCall(ctx: Ctx, e: CallExpr): void {
  for (let i = 0; i < e.args.length; i++) checkExpr(ctx, e.args[i]!);
  e.ty = TY_I32;
  const decl = findDecl(ctx, e.name);
  if (decl !== null && decl.kind === "Fn") {
    callUser(ctx, e, decl);
    return;
  }
  if (e.name === "bitcast" && decl === null) {
    checkBitcast(ctx, e);
    return;
  }
  const target = ctorTarget(ctx, e);
  if (target === null) return;
  if (target !== "none") {
    checkConstructor(ctx.diags, e, target);
    return;
  }
  if (decl !== null) {
    err(ctx, e, "'" + e.name + "' is not a function");
    return;
  }
  const r = checkBuiltin(ctx.diags, e);
  if (r === BUILTIN_NONE) {
    err(ctx, e, "unresolved function '" + e.name + "'");
    return;
  }
  if (r === BUILTIN_FRAGMENT_ONLY && ctx.fn !== null) ctx.fn.usesFragmentOnly = true;
}

function checkBitcast(ctx: Ctx, e: CallExpr): void {
  e.callKind = "bitcast";
  if (e.template === null || e.template.length !== 1 || !e.template[0]!.isType) {
    err(ctx, e, "'bitcast' needs one type argument, e.g. bitcast<u32>(x)");
    return;
  }
  const to = resolveType(ctx, e.template[0]!.type);
  if (to === null) return;
  e.ty = to;
  if (e.args.length !== 1) {
    err(ctx, e, "'bitcast' takes one argument");
    return;
  }
  const a = e.args[0]!;
  if (isAbstractType(a.ty!)) concretizeDefault(ctx.diags, a);
  const from = a.ty!;
  const fromScalar = scalarKindOf(from);
  const toScalar = scalarKindOf(to);
  const numeric4 = (s: ScalarKind | ""): boolean => s === "i32" || s === "u32" || s === "f32";
  const sameShape =
    (from.kind === "scalar" && to.kind === "scalar") || (from.kind === "vector" && to.kind === "vector" && from.size === to.size);
  if (!sameShape || !numeric4(fromScalar) || !numeric4(toScalar)) {
    err(ctx, e, "cannot bitcast '" + typeToString(from) + "' to '" + typeToString(to) + "'");
  }
}

function callUser(ctx: Ctx, e: CallExpr, fn: FnDecl): void {
  e.callKind = "user";
  e.fn = fn;
  e.ty = fn.returnTy === null ? TY_VOID : fn.returnTy;
  if (fn.stage !== "") err(ctx, e, "entry point '" + fn.name + "' cannot be called");
  if (ctx.fn !== null && ctx.fn.calls.indexOf(fn) < 0) ctx.fn.calls.push(fn);
  if (e.args.length !== fn.params.length) {
    err(ctx, e, "'" + fn.name + "' takes " + fn.params.length + " argument(s) but " + e.args.length + " were given");
    return;
  }
  for (let i = 0; i < e.args.length; i++) {
    const want = fn.params[i]!.ty;
    if (want === null) continue;
    const a = e.args[i]!;
    if (!convertExpr(ctx.diags, a, want) && !typeEquals(a.ty!, want)) {
      err(ctx, a, "argument " + (i + 1) + " of '" + fn.name + "' expects '" + typeToString(want) + "' but found '" + typeToString(a.ty!) + "'");
    }
  }
}

function checkUnary(ctx: Ctx, e: Extract<Expr, { kind: "Unary" }>): void {
  checkExpr(ctx, e.operand);
  const t = e.operand.ty!;
  e.ty = t;
  if (e.op === "*" || e.op === "&") {
    err(ctx, e, "pointers are not supported yet");
    return;
  }
  if (e.op === "!") {
    if (!((t.kind === "scalar" || t.kind === "vector") && t.scalar === "bool")) {
      err(ctx, e, "'!' requires bool, found '" + typeToString(t) + "'");
      return;
    }
  } else if (e.op === "~") {
    const s = scalarKindOf(t);
    if (!((t.kind === "scalar" || t.kind === "vector") && s !== "" && isIntScalar(s))) {
      err(ctx, e, "'~' requires an integer, found '" + typeToString(t) + "'");
      return;
    }
  } else {
    const s = scalarKindOf(t);
    if (!isNumericShape(t) || s === "u32") {
      err(ctx, e, "cannot negate '" + typeToString(t) + "'");
      return;
    }
  }
  if (e.operand.constValue !== undefined && t.kind === "scalar") {
    const r = foldUnary(e.op, e.operand.constValue, t.scalar);
    if (r.error !== "") err(ctx, e, r.error);
    else e.constValue = r.value;
  }
}

function sameVectorShape(a: Type, b: Type): boolean {
  if (a.kind === "scalar" && b.kind === "scalar") return true;
  if (a.kind === "vector" && b.kind === "vector") return a.size === b.size;
  return false;
}

function typeBinary(ctx: Ctx, e: BinaryExpr): void {
  const op = e.op;
  const a = e.left;
  const b = e.right;
  const ta = a.ty!;
  const tb = b.ty!;
  e.ty = TY_I32;

  if (op === "&&" || op === "||") {
    if (!isBoolScalar(ta) || !isBoolScalar(tb)) {
      err(ctx, e, "'" + op + "' requires bool operands, found '" + typeToString(ta) + "' and '" + typeToString(tb) + "'");
      return;
    }
    e.ty = TY_BOOL;
    foldScalarBinary(ctx, e, "bool");
    return;
  }

  const isCompare = op === "==" || op === "!=" || op === "<" || op === ">" || op === "<=" || op === ">=";
  const isShift = op === "<<" || op === ">>";
  const isBitwise = op === "&" || op === "|" || op === "^";

  if (isShift) {
    const sa = scalarKindOf(ta);
    const sb = scalarKindOf(tb);
    if ((ta.kind !== "scalar" && ta.kind !== "vector") || sa === "" || !isIntScalar(sa)) {
      err(ctx, e, "'" + op + "' requires an integer left operand, found '" + typeToString(ta) + "'");
      return;
    }
    if (!sameVectorShape(ta, tb) || sb === "" || !(sb === "u32" || sb === "ai")) {
      err(ctx, e, "'" + op + "' requires a u32 right operand, found '" + typeToString(tb) + "'");
      return;
    }
    if (sb === "ai" && !convertExpr(ctx.diags, b, withScalar(tb, "u32"))) return;
    e.ty = ta;
    foldScalarBinary(ctx, e, sa);
    return;
  }

  // The remaining operators unify the element kinds of both operands.
  const sa = scalarKindOf(ta);
  const sb = scalarKindOf(tb);
  const bothScalarLike = (ta.kind === "scalar" || ta.kind === "vector" || ta.kind === "matrix") && (tb.kind === "scalar" || tb.kind === "vector" || tb.kind === "matrix");
  if (!bothScalarLike || sa === "" || sb === "") {
    err(ctx, e, "cannot apply '" + op + "' to '" + typeToString(ta) + "' and '" + typeToString(tb) + "'");
    return;
  }
  const s = unifyScalar(sa, sb);
  if (s === "") {
    err(ctx, e, "cannot apply '" + op + "' to '" + typeToString(ta) + "' and '" + typeToString(tb) + "'");
    return;
  }
  if (sa !== s && !convertExpr(ctx.diags, a, withScalar(ta, s))) return;
  if (sb !== s && !convertExpr(ctx.diags, b, withScalar(tb, s))) return;
  const ua = a.ty!;
  const ub = b.ty!;

  if (isCompare) {
    const numericOnly = op !== "==" && op !== "!=";
    if (!sameVectorShape(ua, ub)) {
      err(ctx, e, "cannot compare '" + typeToString(ua) + "' with '" + typeToString(ub) + "'");
      return;
    }
    if (numericOnly && s === "bool") {
      err(ctx, e, "'" + op + "' requires numeric operands");
      return;
    }
    e.ty = ua.kind === "vector" ? vectorType(ua.size, "bool") : TY_BOOL;
    foldScalarBinary(ctx, e, s);
    return;
  }

  if (isBitwise) {
    if (!sameVectorShape(ua, ub)) {
      err(ctx, e, "'" + op + "' requires operands of the same shape");
      return;
    }
    if (!(isIntScalar(s) || (s === "bool" && op !== "^"))) {
      err(ctx, e, "'" + op + "' requires integer operands, found '" + typeToString(ua) + "'");
      return;
    }
    e.ty = ua;
    foldScalarBinary(ctx, e, s);
    return;
  }

  // arithmetic: + - * / %
  if (s === "bool") {
    err(ctx, e, "'" + op + "' cannot be applied to bool");
    return;
  }
  const result = arithmeticShape(op, ua, ub, s);
  if (result === null) {
    err(ctx, e, "cannot apply '" + op + "' to '" + typeToString(ua) + "' and '" + typeToString(ub) + "'");
    return;
  }
  e.ty = result;
  if (result.kind === "scalar") foldScalarBinary(ctx, e, s);
}

function arithmeticShape(op: string, a: Type, b: Type, s: ScalarKind): Type | null {
  const ka = a.kind;
  const kb = b.kind;
  if (ka === "scalar" && kb === "scalar") return a;
  if (ka === "vector" && kb === "vector") return a.size === b.size ? a : null;
  if (ka === "vector" && kb === "scalar") return a;
  if (ka === "scalar" && kb === "vector") return b;
  const floatOk = isFloatScalar(s);
  if (!floatOk) return null;
  if (ka === "matrix" && kb === "matrix") {
    if (op === "+" || op === "-") return a.cols === b.cols && a.rows === b.rows ? a : null;
    if (op === "*") return a.cols === b.rows ? matrixType(b.cols, a.rows, s) : null;
    return null;
  }
  if (op !== "*") {
    return null;
  }
  if (ka === "matrix" && kb === "scalar") return a;
  if (ka === "scalar" && kb === "matrix") return b;
  if (ka === "matrix" && kb === "vector") return a.cols === b.size ? vectorType(a.rows, s) : null;
  if (ka === "vector" && kb === "matrix") return a.size === b.rows ? vectorType(b.cols, s) : null;
  return null;
}

function foldScalarBinary(ctx: Ctx, e: BinaryExpr, s: ScalarKind): void {
  if (e.left.constValue === undefined || e.right.constValue === undefined) return;
  if (e.left.ty!.kind !== "scalar" || e.right.ty!.kind !== "scalar") return;
  const r = foldBinary(e.op, e.left.constValue, e.right.constValue, s);
  if (r.error !== "") err(ctx, e, r.error);
  else e.constValue = r.value;
}

const SWIZZLE_XYZW = "xyzw";
const SWIZZLE_RGBA = "rgba";

function checkMember(ctx: Ctx, e: Extract<Expr, { kind: "Member" }>): void {
  checkExpr(ctx, e.object);
  const t = e.object.ty!;
  e.ty = TY_I32;
  if (t.kind === "struct") {
    for (let i = 0; i < t.members.length; i++) {
      if (t.members[i]!.name === e.member) {
        e.ty = t.members[i]!.ty;
        return;
      }
    }
    err(ctx, e, "struct '" + t.name + "' has no member '" + e.member + "'");
    return;
  }
  if (t.kind === "vector") {
    const m = e.member;
    if (m.length < 1 || m.length > 4) {
      err(ctx, e, "invalid swizzle '" + m + "'");
      return;
    }
    let set = "";
    if (SWIZZLE_XYZW.indexOf(m.charAt(0)) >= 0) set = SWIZZLE_XYZW;
    else if (SWIZZLE_RGBA.indexOf(m.charAt(0)) >= 0) set = SWIZZLE_RGBA;
    else {
      err(ctx, e, "vector has no member '" + m + "'");
      return;
    }
    const idx: number[] = [];
    for (let i = 0; i < m.length; i++) {
      const k = set.indexOf(m.charAt(i));
      if (k < 0) {
        err(ctx, e, "invalid swizzle '" + m + "'");
        return;
      }
      if (k >= t.size) {
        err(ctx, e, "swizzle '" + m + "' is out of range for '" + typeToString(t) + "'");
        return;
      }
      idx.push(k);
    }
    e.swizzle = idx;
    e.ty = idx.length === 1 ? scalarType(t.scalar) : vectorType(idx.length, t.scalar);
    return;
  }
  err(ctx, e, "'" + typeToString(t) + "' has no member '" + e.member + "'");
}

function checkIndex(ctx: Ctx, e: Extract<Expr, { kind: "Index" }>): void {
  checkExpr(ctx, e.object);
  checkExpr(ctx, e.index);
  const t = e.object.ty!;
  e.ty = TY_I32;
  const it = e.index.ty!;
  if (isAbstractType(it)) {
    if (!convertExpr(ctx.diags, e.index, TY_I32)) {
      err(ctx, e.index, "index must be an integer");
      return;
    }
  } else if (!(it.kind === "scalar" && (it.scalar === "i32" || it.scalar === "u32"))) {
    err(ctx, e.index, "index must be i32 or u32, found '" + typeToString(it) + "'");
    return;
  }
  let count = 0;
  if (t.kind === "array") {
    e.ty = t.elem;
    count = t.count;
  } else if (t.kind === "vector") {
    e.ty = scalarType(t.scalar);
    count = t.size;
  } else if (t.kind === "matrix") {
    e.ty = vectorType(t.rows, t.scalar);
    count = t.cols;
  } else {
    err(ctx, e, "cannot index into '" + typeToString(t) + "'");
    return;
  }
  if (e.index.constValue !== undefined && count > 0 && (e.index.constValue < 0 || e.index.constValue >= count)) {
    err(ctx, e.index, "index " + e.index.constValue + " is out of bounds for '" + typeToString(t) + "'");
  }
}

// ---- const-expressions -------------------------------------------------------------------

function isConstExpr(ctx: Ctx, e: Expr): boolean {
  switch (e.kind) {
    case "Lit": return true;
    case "Ident": return e.sym !== null && (e.sym.kind === "const" || (e.sym.kind === "local" && !e.sym.mutable && e.constValue !== undefined));
    case "Unary": return isConstExpr(ctx, e.operand);
    case "Binary": return isConstExpr(ctx, e.left) && isConstExpr(ctx, e.right);
    case "Member": return isConstExpr(ctx, e.object);
    case "Index": return isConstExpr(ctx, e.object) && isConstExpr(ctx, e.index);
    case "Call": {
      if (e.callKind === "user") return false;
      for (let i = 0; i < e.args.length; i++) {
        if (!isConstExpr(ctx, e.args[i]!)) return false;
      }
      return true;
    }
  }
}

function ensureConst(ctx: Ctx, d: ConstDecl): void {
  if (d.ty !== null) return;
  if (d.resolving) {
    err(ctx, d.pos, "'" + d.name + "' is defined in terms of itself");
    d.ty = TY_I32;
    return;
  }
  d.resolving = true;
  // Evaluate in module scope: no locals, no current function.
  const savedScopes = ctx.scopes;
  const savedFn = ctx.fn;
  ctx.scopes = [];
  ctx.fn = null;
  checkExpr(ctx, d.init);
  if (!isConstExpr(ctx, d.init)) err(ctx, d.init, "'const' initializer must be a const-expression");
  if (d.typeExpr !== null) {
    const want = resolveType(ctx, d.typeExpr);
    if (want === null) {
      d.ty = TY_I32;
    } else {
      if (!convertExpr(ctx.diags, d.init, want) && !typeEquals(d.init.ty!, want)) {
        err(ctx, d.init, "cannot initialize '" + typeToString(want) + "' with '" + typeToString(d.init.ty!) + "'");
      }
      d.ty = want;
    }
  } else if (d.init.ty!.kind === "scalar" && isAbstractType(d.init.ty!)) {
    // Abstract scalar constants stay abstract: `const K = 2.0;` serves f32 and abstract contexts.
    d.ty = d.init.ty!;
  } else {
    concretizeDefault(ctx.diags, d.init);
    d.ty = d.init.ty!;
  }
  d.constValue = d.init.constValue;
  ctx.scopes = savedScopes;
  ctx.fn = savedFn;
  d.resolving = false;
}

// ---- statements -----------------------------------------------------------------------------

function checkCondition(ctx: Ctx, e: Expr, what: string): void {
  checkExpr(ctx, e);
  if (!isBoolScalar(e.ty!)) err(ctx, e, what + " must be bool, found '" + typeToString(e.ty!) + "'");
}

function lvalueError(ctx: Ctx, e: Expr): string {
  // "" when `e` can be assigned to; otherwise the reason.
  if (e.kind === "Ident") {
    const s = e.sym;
    if (s === null) return "";
    if (s.kind === "local") return s.mutable ? "" : "cannot assign to '" + e.name + "' (not a 'var')";
    if (s.kind === "param") return "cannot assign to parameter '" + e.name + "'";
    if (s.kind === "const") return "cannot assign to constant '" + e.name + "'";
    if (s.kind === "global") {
      const d = s.decl;
      if (d.addressSpace === "private" || d.addressSpace === "workgroup") return "";
      if (d.addressSpace === "storage" && d.access === "read_write") return "";
      return "cannot assign to '" + e.name + "' (read-only resource)";
    }
    return "cannot assign to '" + e.name + "'";
  }
  if (e.kind === "Member") {
    if (e.swizzle.length > 1) return "cannot assign to a swizzle of more than one component";
    return lvalueError(ctx, e.object);
  }
  if (e.kind === "Index") return lvalueError(ctx, e.object);
  return "this expression cannot be assigned to";
}

function checkDeclStmt(ctx: Ctx, s: Extract<Stmt, { kind: "Decl" }>): void {
  let ty: Type | null = null;
  let constValue: number | undefined = undefined;
  if (s.init !== null) checkExpr(ctx, s.init);
  if (s.typeExpr !== null) {
    ty = resolveType(ctx, s.typeExpr);
    if (ty !== null && s.init !== null) {
      if (!convertExpr(ctx.diags, s.init, ty) && !typeEquals(s.init.ty!, ty)) {
        err(ctx, s.init, "cannot initialize '" + typeToString(ty) + "' with '" + typeToString(s.init.ty!) + "'");
      }
    }
  } else if (s.init !== null) {
    if (s.declKind === "const" && s.init.ty!.kind === "scalar" && isAbstractType(s.init.ty!)) {
      ty = s.init.ty!;
      constValue = s.init.constValue;
    } else {
      concretizeDefault(ctx.diags, s.init);
      ty = s.init.ty!;
    }
  }
  if (ty === null) ty = TY_I32;
  if (s.declKind === "const") {
    if (s.init !== null && !isConstExpr(ctx, s.init)) err(ctx, s.init, "'const' initializer must be a const-expression");
    if (s.init !== null && constValue === undefined) constValue = s.init.constValue;
  }
  if (!isConstructible(ty)) {
    err(ctx, s.pos, "'" + typeToString(ty) + "' cannot be the type of a local value");
  }
  s.ty = ty;
  const sym: Sym = symLocal(s.name, ty, s.declKind === "var", uniqueLocalName(ctx, s.name), constValue);
  s.sym = sym;
  declareLocal(ctx, s.name, sym, s.pos);
}

function checkBlockBody(ctx: Ctx, b: BlockStmt): void {
  for (let i = 0; i < b.stmts.length; i++) checkStmt(ctx, b.stmts[i]!);
}

function checkScopedBlock(ctx: Ctx, b: BlockStmt): void {
  pushScope(ctx);
  checkBlockBody(ctx, b);
  popScope(ctx);
}

function checkStmt(ctx: Ctx, s: Stmt): void {
  switch (s.kind) {
    case "Block":
      checkScopedBlock(ctx, s);
      return;
    case "Decl":
      checkDeclStmt(ctx, s);
      return;
    case "Assign": {
      if (s.lhs === null) {
        checkExpr(ctx, s.rhs);
        concretizeDefault(ctx.diags, s.rhs);
        return;
      }
      checkExpr(ctx, s.lhs);
      checkExpr(ctx, s.rhs);
      const reason = lvalueError(ctx, s.lhs);
      if (reason !== "") err(ctx, s.lhs, reason);
      const lt = s.lhs.ty!;
      if (s.op === "=") {
        if (!convertExpr(ctx.diags, s.rhs, lt) && !typeEquals(s.rhs.ty!, lt)) {
          err(ctx, s.rhs, "cannot assign '" + typeToString(s.rhs.ty!) + "' to '" + typeToString(lt) + "'");
        }
        return;
      }
      const synthetic: BinaryExpr = {
        kind: "Binary",
        op: s.op.slice(0, s.op.length - 1),
        left: s.lhs,
        right: s.rhs,
        pos: s.pos,
        ty: null,
        constValue: undefined,
      };
      typeBinary(ctx, synthetic);
      if (!typeEquals(synthetic.ty!, lt)) {
        err(ctx, s.rhs, "'" + s.op + "' would produce '" + typeToString(synthetic.ty!) + "', not '" + typeToString(lt) + "'");
      }
      return;
    }
    case "IncDec": {
      checkExpr(ctx, s.target);
      const reason = lvalueError(ctx, s.target);
      if (reason !== "") err(ctx, s.target, reason);
      const t = s.target.ty!;
      if (!(t.kind === "scalar" && (t.scalar === "i32" || t.scalar === "u32"))) {
        err(ctx, s.target, "'" + s.op + "' requires an i32 or u32 variable");
      }
      return;
    }
    case "If":
      checkCondition(ctx, s.cond, "'if' condition");
      checkScopedBlock(ctx, s.then);
      if (s.else !== null) checkStmt(ctx, s.else);
      return;
    case "For": {
      pushScope(ctx);
      if (s.init !== null) checkStmt(ctx, s.init);
      if (s.cond !== null) checkCondition(ctx, s.cond, "'for' condition");
      if (s.update !== null) checkStmt(ctx, s.update);
      ctx.loopDepth++;
      checkScopedBlock(ctx, s.body);
      ctx.loopDepth--;
      popScope(ctx);
      return;
    }
    case "While":
      checkCondition(ctx, s.cond, "'while' condition");
      ctx.loopDepth++;
      checkScopedBlock(ctx, s.body);
      ctx.loopDepth--;
      return;
    case "Switch": {
      checkExpr(ctx, s.selector);
      let selTy = s.selector.ty!;
      if (isAbstractType(selTy)) {
        convertExpr(ctx.diags, s.selector, TY_I32);
        selTy = s.selector.ty!;
      }
      if (!(selTy.kind === "scalar" && (selTy.scalar === "i32" || selTy.scalar === "u32"))) {
        err(ctx, s.selector, "'switch' selector must be i32 or u32, found '" + typeToString(selTy) + "'");
      }
      let defaults = 0;
      const seen: number[] = [];
      for (let i = 0; i < s.cases.length; i++) {
        const c = s.cases[i]!;
        if (c.isDefault) defaults++;
        for (let k = 0; k < c.selectors.length; k++) {
          const sel = c.selectors[k]!;
          checkExpr(ctx, sel);
          if (!convertExpr(ctx.diags, sel, selTy) && !typeEquals(sel.ty!, selTy)) {
            err(ctx, sel, "case selector must be '" + typeToString(selTy) + "'");
          } else if (sel.constValue === undefined) {
            err(ctx, sel, "case selector must be a constant");
          } else if (seen.indexOf(sel.constValue) >= 0) {
            err(ctx, sel, "duplicate case selector " + sel.constValue);
          } else {
            seen.push(sel.constValue);
          }
        }
        ctx.switchDepth++;
        checkScopedBlock(ctx, c.body);
        ctx.switchDepth--;
      }
      if (defaults !== 1) err(ctx, s.pos, "'switch' needs exactly one 'default' clause");
      return;
    }
    case "Break":
      if (ctx.loopDepth === 0 && ctx.switchDepth === 0) err(ctx, s.pos, "'break' outside of a loop or switch");
      return;
    case "Continue":
      if (ctx.loopDepth === 0) err(ctx, s.pos, "'continue' outside of a loop");
      return;
    case "Discard":
      if (ctx.fn !== null) ctx.fn.usesDiscard = true;
      return;
    case "Return": {
      const fn = ctx.fn;
      if (fn === null) return;
      const want = fn.returnTy;
      if (s.value === null) {
        if (want !== null) err(ctx, s.pos, "'" + fn.name + "' must return a value of type '" + typeToString(want) + "'");
        return;
      }
      checkExpr(ctx, s.value);
      if (want === null) {
        err(ctx, s.value, "'" + fn.name + "' does not return a value");
        return;
      }
      if (!convertExpr(ctx.diags, s.value, want) && !typeEquals(s.value.ty!, want)) {
        err(ctx, s.value, "cannot return '" + typeToString(s.value.ty!) + "' from a function returning '" + typeToString(want) + "'");
      }
      return;
    }
    case "CallStmt": {
      checkExpr(ctx, s.call);
      if (s.call.callKind === "builtin" || s.call.callKind === "convert" || s.call.callKind === "vector" || s.call.callKind === "matrix" || s.call.callKind === "array" || s.call.callKind === "struct") {
        err(ctx, s.call, "the result of '" + s.call.name + "' must be used");
      }
      return;
    }
  }
}

// ---- control-flow facts ------------------------------------------------------------------

function containsBreak(s: Stmt, inLoopOrSwitch: boolean): boolean {
  switch (s.kind) {
    case "Break": return !inLoopOrSwitch;
    case "Block":
      for (let i = 0; i < s.stmts.length; i++) if (containsBreak(s.stmts[i]!, inLoopOrSwitch)) return true;
      return false;
    case "If":
      return containsBreak(s.then, inLoopOrSwitch) || (s.else !== null && containsBreak(s.else, inLoopOrSwitch));
    case "For":
    case "While":
      return containsBreak(s.body, true);
    case "Switch":
      for (let i = 0; i < s.cases.length; i++) if (containsBreak(s.cases[i]!.body, true)) return true;
      return false;
    default:
      return false;
  }
}

function terminates(s: Stmt): boolean {
  switch (s.kind) {
    case "Return": return true;
    case "Block": return blockTerminates(s);
    case "If": return s.else !== null && terminates(s.then) && terminates(s.else);
    case "Switch": {
      for (let i = 0; i < s.cases.length; i++) {
        const body = s.cases[i]!.body;
        if (!blockTerminates(body) || containsBreak(body, false)) return false;
      }
      return s.cases.length > 0;
    }
    case "While": {
      const c = s.cond;
      return c.constValue === 1 && c.ty !== null && c.ty.kind === "scalar" && c.ty.scalar === "bool" && !containsBreak(s.body, false);
    }
    case "For":
      return s.cond === null && !containsBreak(s.body, false);
    default:
      return false;
  }
}

function blockTerminates(b: BlockStmt): boolean {
  for (let i = 0; i < b.stmts.length; i++) {
    if (terminates(b.stmts[i]!)) return true;
  }
  return false;
}

// ---- module -----------------------------------------------------------------------------------

function checkGlobalVar(ctx: Ctx, g: GlobalVarDecl): void {
  const ty = resolveType(ctx, g.typeExpr);
  g.ty = ty === null ? TY_I32 : ty;
  if (ty === null) return;
  let group = -1;
  let binding = -1;
  for (let i = 0; i < g.attrs.length; i++) {
    const a = g.attrs[i]!;
    if (a.name === "group") {
      const v = attrIntArg(ctx, a);
      if (v !== null) group = v;
    } else if (a.name === "binding") {
      const v = attrIntArg(ctx, a);
      if (v !== null) binding = v;
    } else {
      err(ctx, a, "attribute '@" + a.name + "' is not allowed on a variable");
    }
  }
  g.group = group;
  g.binding = binding;
  const resource = g.addressSpace === "uniform" || g.addressSpace === "storage" || g.addressSpace === "";
  if (resource && (group < 0 || binding < 0)) {
    err(ctx, g.pos, "resource variable '" + g.name + "' needs @group and @binding");
  }
  if (!resource && (group >= 0 || binding >= 0)) {
    err(ctx, g.pos, "'" + g.name + "' cannot have @group/@binding");
  }
  if (g.addressSpace === "") {
    if (ty.kind !== "texture" && ty.kind !== "sampler") {
      err(ctx, g.pos, "a variable without an address space must be a texture or sampler, found '" + typeToString(ty) + "'");
    }
  } else if (ty.kind === "texture" || ty.kind === "sampler") {
    err(ctx, g.pos, "textures and samplers cannot live in the '" + g.addressSpace + "' address space");
  }
  if (g.addressSpace === "uniform") {
    if (g.access !== "") err(ctx, g.pos, "'uniform' variables take no access mode");
    if (!isConstructible(ty)) err(ctx, g.pos, "'" + typeToString(ty) + "' cannot be stored in a uniform buffer");
    else if (!isHostShareable(ty)) err(ctx, g.pos, "type '" + typeToString(ty) + "' cannot be used in address space 'uniform' as it is non-host-shareable");
  }
  if (g.addressSpace === "private" && !isConstructible(ty)) err(ctx, g.pos, "'" + typeToString(ty) + "' cannot be the type of a private variable");
  if (g.addressSpace === "storage" && g.access === "") g.access = "read";
  if (g.addressSpace === "storage") err(ctx, g.pos, "storage buffers are not supported yet");
  if (g.addressSpace === "workgroup") err(ctx, g.pos, "workgroup variables are not supported yet");
  if (g.addressSpace === "function") err(ctx, g.pos, "'function' address space is only valid on locals");
  if (g.init !== null) {
    if (g.addressSpace !== "private") {
      err(ctx, g.pos, "only 'private' variables can have an initializer");
    }
    const savedScopes = ctx.scopes;
    ctx.scopes = [];
    checkExpr(ctx, g.init);
    ctx.scopes = savedScopes;
    if (!isConstExpr(ctx, g.init)) err(ctx, g.init, "module-scope initializer must be a const-expression");
    if (!convertExpr(ctx.diags, g.init, ty) && !typeEquals(g.init.ty!, ty)) {
      err(ctx, g.init, "cannot initialize '" + typeToString(ty) + "' with '" + typeToString(g.init.ty!) + "'");
    }
  }
}

function resolveFnSignature(ctx: Ctx, f: FnDecl): void {
  for (let i = 0; i < f.params.length; i++) {
    const p = f.params[i]!;
    const ty = resolveType(ctx, p.typeExpr);
    p.ty = ty === null ? TY_I32 : ty;
    for (let k = 0; k < i; k++) {
      if (f.params[k]!.name === p.name) err(ctx, p.pos, "duplicate parameter '" + p.name + "'");
    }
  }
  if (f.returnType !== null) {
    const rt = resolveType(ctx, f.returnType);
    f.returnTy = rt;
    if (rt !== null && !isConstructible(rt)) err(ctx, f.returnType.pos, "'" + typeToString(rt) + "' cannot be returned");
  }
  for (let i = 0; i < f.attrs.length; i++) {
    const a = f.attrs[i]!;
    if (a.name === "vertex" || a.name === "fragment" || a.name === "compute") continue;
    if (a.name === "workgroup_size") {
      f.workgroupSize = [];
      for (let k = 0; k < a.args.length; k++) {
        const v = evalConstInt(ctx, a.args[k]!);
        f.workgroupSize.push(v === null ? 1 : v);
      }
      continue;
    }
    err(ctx, a, "attribute '@" + a.name + "' is not allowed on a function");
  }
}

function checkFnBody(ctx: Ctx, f: FnDecl): void {
  ctx.fn = f;
  ctx.scopes = [];
  ctx.fnNames = [];
  ctx.loopDepth = 0;
  ctx.switchDepth = 0;
  pushScope(ctx);
  for (let i = 0; i < f.params.length; i++) {
    const p: ParamDecl = f.params[i]!;
    const sym: Sym = symParam(p.name, p.ty!, uniqueLocalName(ctx, p.name));
    p.sym = sym;
    declareLocal(ctx, p.name, sym, p.pos);
  }
  checkBlockBody(ctx, f.body);
  popScope(ctx);
  if (f.returnTy !== null && !blockTerminates(f.body)) {
    err(ctx, f.pos, "function '" + f.name + "' must return a value on every path");
  }
  ctx.fn = null;
}

// ---- entry points -------------------------------------------------------------------------------

interface IoCheck {
  ctx: Ctx;
  locations: number[];
  hasPosition: boolean;
}

function checkIoVar(io: IoCheck, stage: string, isInput: boolean, ty: Type, attrs: IoAttrs, pos: { line: number; col: number }): void {
  const ctx = io.ctx;
  if (attrs.location >= 0 && attrs.builtin !== "") {
    err(ctx, pos, "a value cannot have both @location and @builtin");
    return;
  }
  if (attrs.location < 0 && attrs.builtin === "") {
    err(ctx, pos, "entry point " + (isInput ? "inputs" : "outputs") + " need @location or @builtin");
    return;
  }
  if (attrs.location >= 0) {
    const s = scalarKindOf(ty);
    if (!((ty.kind === "scalar" || ty.kind === "vector") && s !== "" && s !== "bool")) {
      err(ctx, pos, "@location values must be numeric scalars or vectors, found '" + typeToString(ty) + "'");
      return;
    }
    if (io.locations.indexOf(attrs.location) >= 0) err(ctx, pos, "duplicate @location(" + attrs.location + ")");
    io.locations.push(attrs.location);
    if (attrs.interpolation !== "" && attrs.interpolation !== "flat" && isIntScalar(s as ScalarKind)) {
      err(ctx, pos, "integer values must use @interpolate(flat)");
    }
    if (isIntScalar(s as ScalarKind) && attrs.interpolation === "" && ((stage === "vertex" && !isInput) || (stage === "fragment" && isInput))) {
      err(ctx, pos, "integer inter-stage values must use @interpolate(flat)");
    }
    if (stage === "vertex" && isInput && attrs.interpolation !== "") err(ctx, pos, "vertex inputs cannot be interpolated");
    if (stage === "fragment" && !isInput && attrs.interpolation !== "") err(ctx, pos, "fragment outputs cannot be interpolated");
    return;
  }
  const b = attrs.builtin;
  let want: Type | null = null;
  let allowed = false;
  if (stage === "vertex" && isInput && (b === "vertex_index" || b === "instance_index")) {
    allowed = true;
    want = TY_U32;
  } else if (stage === "vertex" && !isInput && b === "position") {
    allowed = true;
    want = vectorType(4, "f32");
    io.hasPosition = true;
  } else if (stage === "fragment" && isInput && b === "position") {
    allowed = true;
    want = vectorType(4, "f32");
  } else if (stage === "fragment" && isInput && b === "front_facing") {
    allowed = true;
    want = TY_BOOL;
  } else if (stage === "fragment" && isInput && (b === "sample_index" || b === "sample_mask")) {
    allowed = true;
    want = TY_U32;
  } else if (stage === "fragment" && !isInput && b === "frag_depth") {
    allowed = true;
    want = TY_F32;
  } else if (stage === "fragment" && !isInput && b === "sample_mask") {
    allowed = true;
    want = TY_U32;
  }
  if (!allowed) {
    err(ctx, pos, "@builtin(" + b + ") is not valid as a " + stage + " " + (isInput ? "input" : "output"));
    return;
  }
  if (want !== null && !typeEquals(ty, want)) {
    err(ctx, pos, "@builtin(" + b + ") must have type '" + typeToString(want) + "', found '" + typeToString(ty) + "'");
  }
}

function checkIoDirection(ctx: Ctx, f: FnDecl, isInput: boolean): boolean {
  const io: IoCheck = { ctx, locations: [], hasPosition: false };
  if (isInput) {
    for (let i = 0; i < f.params.length; i++) {
      const p = f.params[i]!;
      if (p.ty === null) continue;
      const direct = parseIoAttrs(ctx, p.attrs);
      if (p.ty.kind === "struct" && direct.location < 0 && direct.builtin === "") {
        for (let k = 0; k < p.ty.members.length; k++) {
          const m = p.ty.members[k]!;
          checkIoVar(io, f.stage, true, m.ty, { location: m.location, builtin: m.builtin, interpolation: m.interpolation, sampling: m.sampling }, p.pos);
        }
      } else {
        checkIoVar(io, f.stage, true, p.ty, direct, p.pos);
      }
    }
    return io.hasPosition;
  }
  if (f.returnTy === null) return false;
  const direct = parseIoAttrs(ctx, f.returnAttrs);
  if (f.returnTy.kind === "struct" && direct.location < 0 && direct.builtin === "") {
    for (let k = 0; k < f.returnTy.members.length; k++) {
      const m = f.returnTy.members[k]!;
      checkIoVar(io, f.stage, false, m.ty, { location: m.location, builtin: m.builtin, interpolation: m.interpolation, sampling: m.sampling }, f.pos);
    }
  } else {
    checkIoVar(io, f.stage, false, f.returnTy, direct, f.pos);
  }
  return io.hasPosition;
}

function validateEntryPoint(ctx: Ctx, f: FnDecl): void {
  if (f.stage === "compute") {
    err(ctx, f.pos, "compute entry points are not supported yet");
    return;
  }
  checkIoDirection(ctx, f, true);
  const hasPosition = checkIoDirection(ctx, f, false);
  if (f.stage === "vertex" && !hasPosition) {
    err(ctx, f.pos, "a vertex entry point must return @builtin(position) vec4<f32>");
  }
}

// ---- call graph ------------------------------------------------------------------------------------

function reachableFrom(f: FnDecl): FnDecl[] {
  const seen: FnDecl[] = [];
  const stack: FnDecl[] = [f];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (seen.indexOf(cur) >= 0) continue;
    seen.push(cur);
    for (let i = 0; i < cur.calls.length; i++) stack.push(cur.calls[i]!);
  }
  return seen;
}

function detectRecursion(ctx: Ctx, fns: FnDecl[]): void {
  for (let i = 0; i < fns.length; i++) {
    const f = fns[i]!;
    for (let k = 0; k < f.calls.length; k++) {
      const callee = f.calls[k]!;
      if (reachableFrom(callee).indexOf(f) >= 0) {
        err(ctx, f.pos, "'" + f.name + "' is recursive; WGSL does not allow recursion");
        break;
      }
    }
  }
}

function propagateGlobals(fns: FnDecl[]): void {
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < fns.length; i++) {
      const f = fns[i]!;
      for (let k = 0; k < f.calls.length; k++) {
        const c = f.calls[k]!;
        for (let g = 0; g < c.usedGlobals.length; g++) {
          if (f.usedGlobals.indexOf(c.usedGlobals[g]!) < 0) {
            f.usedGlobals.push(c.usedGlobals[g]!);
            changed = true;
          }
        }
      }
    }
  }
}

function checkStageRestrictions(ctx: Ctx, entry: FnDecl): void {
  const reach = reachableFrom(entry);
  for (let i = 0; i < reach.length; i++) {
    const f = reach[i]!;
    if (entry.stage !== "fragment") {
      if (f.usesDiscard) err(ctx, f.pos, "'discard' is only valid in fragment shaders (reached from '" + entry.name + "')");
      if (f.usesFragmentOnly) err(ctx, f.pos, "derivatives and implicit-LOD texture sampling are only valid in fragment shaders (reached from '" + entry.name + "')");
    }
  }
  // Two resources sharing a binding conflict within one entry point.
  const used = entry.usedGlobals;
  for (let a = 0; a < used.length; a++) {
    for (let b = a + 1; b < used.length; b++) {
      const x = used[a]!;
      const y = used[b]!;
      if (x.group >= 0 && x.group === y.group && x.binding === y.binding) {
        err(ctx, y.pos, "'" + y.name + "' and '" + x.name + "' use the same @group(" + x.group + ") @binding(" + x.binding + ") in '" + entry.name + "'");
      }
    }
  }
}

export function checkModule(ast: ModuleAst): CheckedModule {
  const ctx: Ctx = {
    diags: [],
    decls: ast.decls,
    aliases: [],
    structResolving: [],
    scopes: [],
    fn: null,
    loopDepth: 0,
    switchDepth: 0,
    fnNames: [],
    counter: 0,
  };
  const structs: StructDecl[] = [];
  const consts: ConstDecl[] = [];
  const globals: GlobalVarDecl[] = [];
  const fns: FnDecl[] = [];

  for (let i = 0; i < ast.decls.length; i++) {
    const d = ast.decls[i]!;
    for (let k = 0; k < i; k++) {
      if (ast.decls[k]!.name === d.name) {
        err(ctx, d.pos, "redeclaration of '" + d.name + "'");
        break;
      }
    }
    if (d.kind === "Struct") structs.push(d);
    else if (d.kind === "Const") consts.push(d);
    else if (d.kind === "GlobalVar") globals.push(d);
    else if (d.kind === "Fn") fns.push(d);
  }

  for (let i = 0; i < ast.decls.length; i++) {
    const d = ast.decls[i]!;
    if (d.kind === "Alias") aliasType(ctx, d);
  }
  for (let i = 0; i < structs.length; i++) structType(ctx, structs[i]!);
  for (let i = 0; i < consts.length; i++) ensureConst(ctx, consts[i]!);
  for (let i = 0; i < globals.length; i++) checkGlobalVar(ctx, globals[i]!);
  for (let i = 0; i < fns.length; i++) resolveFnSignature(ctx, fns[i]!);
  for (let i = 0; i < fns.length; i++) checkFnBody(ctx, fns[i]!);

  const entryPoints: FnDecl[] = [];
  for (let i = 0; i < fns.length; i++) {
    if (fns[i]!.stage !== "") {
      entryPoints.push(fns[i]!);
      validateEntryPoint(ctx, fns[i]!);
    }
  }
  detectRecursion(ctx, fns);
  propagateGlobals(fns);
  for (let i = 0; i < entryPoints.length; i++) checkStageRestrictions(ctx, entryPoints[i]!);

  return { ast, diagnostics: ctx.diags, structs, consts, globals, fns, entryPoints };
}

export { scalarFits };
