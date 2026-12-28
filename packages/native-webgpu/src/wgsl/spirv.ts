// SPIR-V writer for a checked WGSL module (Vulkan 1.0 flavour, SPIR-V 1.0). Consumes
// the same annotated tree the MSL writer does and trusts it.
//
// One entry point per module: WebGPU builds each pipeline stage from one entry
// point, so the module holds that entry point, the helper functions it reaches and the
// globals it uses. The WGSL entry function is compiled as an ordinary function over
// plain values; a generated `void main()` wrapper loads the stage inputs, calls it
// and stores the stage outputs. Resource bindings map straight to descriptor
// (set = group, binding = binding).
//
// Semantics the target does not give for free are emitted inline: integer division
// and remainder by zero and MIN/-1, shift-count masking and clamped dynamic indexing,
// the same ones the MSL writer guarantees.
//
// Not supported (reported as diagnostics): compute, f16, depth/multisampled/storage
// textures, comparison samplers, runtime-sized arrays, matrices in uniform buffers
// whose columns are not 16 bytes apart, `switch` selectors that are not constants.
import type { Diagnostic } from "./diagnostic.ts";
import type { CheckedModule } from "./check.ts";
import type { CallExpr, Expr, FnDecl, GlobalVarDecl, Stmt } from "./ast.ts";
import type { EntryPointInfo, IoInfo, ResourceInfo } from "./reflect.ts";
import { alignOf, arrayStride, roundUp, scalarKindOf, scalarType, wgslSizeOf, typeToString, vectorType } from "./types.ts";
import type { ScalarKind, StructType, Type } from "./types.ts";
import {
  CAP_DERIVATIVE_CONTROL,
  CAP_IMAGE_QUERY,
  CAP_MATRIX,
  CAP_SAMPLED_1D,
  CAP_SAMPLE_RATE_SHADING,
  CAP_SHADER,
  DEC_ARRAY_STRIDE,
  DEC_BINDING,
  DEC_BLOCK,
  DEC_BUILTIN,
  DEC_CENTROID,
  DEC_COL_MAJOR,
  DEC_DESCRIPTOR_SET,
  DEC_FLAT,
  DEC_LOCATION,
  DEC_MATRIX_STRIDE,
  DEC_NO_PERSPECTIVE,
  DEC_OFFSET,
  DEC_SAMPLE,
  EXEC_FRAGMENT,
  EXEC_VERTEX,
  MODE_DEPTH_REPLACING,
  MODE_ORIGIN_UPPER_LEFT,
  OP_ACCESS_CHAIN,
  OP_ALL,
  OP_ANY,
  OP_BITCAST,
  OP_BITWISE_AND,
  OP_BITWISE_OR,
  OP_BITWISE_XOR,
  OP_BRANCH,
  OP_BRANCH_CONDITIONAL,
  OP_COMPOSITE_CONSTRUCT,
  OP_COMPOSITE_EXTRACT,
  OP_CONVERT_F_TO_S,
  OP_CONVERT_F_TO_U,
  OP_CONVERT_S_TO_F,
  OP_CONVERT_U_TO_F,
  OP_DOT,
  OP_DPDX_COARSE,
  OP_DPDX_FINE,
  OP_DPDY_COARSE,
  OP_DPDY_FINE,
  OP_ENTRY_POINT,
  OP_EXECUTION_MODE,
  OP_EXT_INST,
  OP_FUNCTION,
  OP_FUNCTION_CALL,
  OP_FUNCTION_END,
  OP_FUNCTION_PARAMETER,
  OP_FWIDTH_COARSE,
  OP_FWIDTH_FINE,
  OP_F_ADD,
  OP_F_DIV,
  OP_F_NEGATE,
  OP_F_MUL,
  OP_F_ORD_EQUAL,
  OP_F_ORD_GREATER_THAN,
  OP_F_ORD_GREATER_THAN_EQUAL,
  OP_F_ORD_LESS_THAN,
  OP_F_ORD_LESS_THAN_EQUAL,
  OP_F_REM,
  OP_F_SUB,
  OP_F_UNORD_NOT_EQUAL,
  OP_IMAGE_FETCH,
  OP_IMAGE_QUERY_LEVELS,
  OP_IMAGE_QUERY_SIZE_LOD,
  OP_IMAGE_SAMPLE_EXPLICIT_LOD,
  OP_IMAGE_SAMPLE_IMPLICIT_LOD,
  OP_I_ADD,
  OP_I_EQUAL,
  OP_I_MUL,
  OP_I_NOT_EQUAL,
  OP_I_SUB,
  OP_KILL,
  OP_LABEL,
  OP_LOAD,
  OP_LOGICAL_AND,
  OP_LOGICAL_EQUAL,
  OP_LOGICAL_NOT,
  OP_LOGICAL_NOT_EQUAL,
  OP_LOGICAL_OR,
  OP_LOOP_MERGE,
  OP_MATRIX_TIMES_MATRIX,
  OP_MATRIX_TIMES_SCALAR,
  OP_MATRIX_TIMES_VECTOR,
  OP_NOT,
  OP_PHI,
  OP_RETURN,
  OP_RETURN_VALUE,
  OP_SAMPLED_IMAGE,
  OP_SELECT,
  OP_SELECTION_MERGE,
  OP_SHIFT_LEFT_LOGICAL,
  OP_SHIFT_RIGHT_ARITHMETIC,
  OP_SHIFT_RIGHT_LOGICAL,
  OP_STORE,
  OP_SWITCH,
  OP_S_DIV,
  OP_S_GREATER_THAN,
  OP_S_GREATER_THAN_EQUAL,
  OP_S_LESS_THAN,
  OP_S_LESS_THAN_EQUAL,
  OP_S_NEGATE,
  OP_S_REM,
  OP_TRANSPOSE,
  OP_UNREACHABLE,
  OP_U_DIV,
  OP_U_GREATER_THAN,
  OP_U_GREATER_THAN_EQUAL,
  OP_U_LESS_THAN,
  OP_U_LESS_THAN_EQUAL,
  OP_U_MOD,
  OP_VARIABLE,
  OP_VECTOR_EXTRACT_DYNAMIC,
  OP_VECTOR_SHUFFLE,
  OP_VECTOR_TIMES_MATRIX,
  OP_VECTOR_TIMES_SCALAR,
  SC_FUNCTION,
  SC_INPUT,
  SC_OUTPUT,
  SC_PRIVATE,
  SC_UNIFORM,
  SC_UNIFORM_CONSTANT,
  spvCapability,
  spvConstBool,
  spvConstComposite,
  spvConstF32,
  spvConstI32,
  spvConstNull,
  spvConstU32,
  spvDecorate,
  spvFinish,
  spvGlobalVariable,
  spvGlslImport,
  spvInst,
  spvMemberDecorate,
  spvMemberName,
  spvName,
  spvNewId,
  spvNewModule,
  spvString,
  spvTypeArray,
  spvTypeBool,
  spvTypeFloat,
  spvTypeFunction,
  spvTypeImage,
  spvTypeInt,
  spvTypeMatrix,
  spvTypePointer,
  spvTypeSampledImage,
  spvTypeSampler,
  spvTypeStruct,
  spvTypeVector,
  spvTypeVoid,
} from "./spirv-module.ts";
import type { SpvModule } from "./spirv-module.ts";

export interface SpirvResult {
  ok: boolean;
  // The module as 32-bit words (each a number in 0..2^32-1).
  words: number[];
  entryPoint: EntryPointInfo | null;
  diagnostics: Diagnostic[];
}

// ---- state ---------------------------------------------------------------------------------

interface SpvLocal {
  name: string;
  value: number;
  // true: `value` is a pointer to a Function variable; false: an SSA value.
  isPtr: boolean;
}

interface SpvFnState {
  vars: number[];
  body: number[];
  terminated: boolean;
  curLabel: number;
  isVoid: boolean;
  breaks: number[];
  continues: number[];
  locals: SpvLocal[];
}

// A pointer-valued expression: where it lives and whether its type carries host layout.
interface SpvRef {
  id: number;
  ty: Type;
  layout: boolean;
  storage: number;
}

interface SpvGlobalInfo {
  decl: GlobalVarDecl;
  id: number;
  // Uniform values that are not structs live in a one-member Block struct.
  wrapped: boolean;
}

interface SpvW {
  m: SpvModule;
  checked: CheckedModule;
  diags: Diagnostic[];
  f: SpvFnState;
  voidTy: number;
  boolTy: number;
  i32Ty: number;
  u32Ty: number;
  f32Ty: number;
  stage: string;
  globals: SpvGlobalInfo[];
  fnDecls: FnDecl[];
  fnIds: number[];
}

function spvFail(w: SpvW, pos: { line: number; col: number }, message: string): void {
  w.diags.push({ severity: "error", message, line: pos.line, col: pos.col });
}

function spvNewFnState(isVoid: boolean): SpvFnState {
  const f: SpvFnState = { vars: [], body: [], terminated: false, curLabel: 0, isVoid, breaks: [], continues: [], locals: [] };
  return f;
}

// ---- emission primitives -------------------------------------------------------------------

function spvLabel(w: SpvW, id: number): void {
  spvInst(w.f.body, OP_LABEL, [id]);
  w.f.curLabel = id;
  w.f.terminated = false;
}

// Code after a terminator is unreachable but must still sit in a well-formed block.
function spvReviveBlock(w: SpvW): void {
  if (w.f.terminated) spvLabel(w, spvNewId(w.m));
}

function spvEmit(w: SpvW, op: number, operands: number[]): void {
  spvReviveBlock(w);
  spvInst(w.f.body, op, operands);
}

function spvEmitR(w: SpvW, op: number, resultTy: number, operands: number[]): number {
  spvReviveBlock(w);
  const id = spvNewId(w.m);
  const all: number[] = [resultTy, id];
  for (let i = 0; i < operands.length; i++) all.push(operands[i]!);
  spvInst(w.f.body, op, all);
  return id;
}

function spvTerminate(w: SpvW, op: number, operands: number[]): void {
  spvEmit(w, op, operands);
  w.f.terminated = true;
}

function spvBranch(w: SpvW, target: number): void {
  spvTerminate(w, OP_BRANCH, [target]);
}

// ---- types ---------------------------------------------------------------------------------

function spvScalarId(w: SpvW, s: ScalarKind, pos: { line: number; col: number }): number {
  if (s === "bool") return w.boolTy;
  if (s === "i32" || s === "ai") return w.i32Ty;
  if (s === "u32") return w.u32Ty;
  if (s === "f16") spvFail(w, pos, "f16 is not supported by the SPIR-V writer");
  return w.f32Ty;
}

const NOWHERE = { line: 1, col: 1 };

function spvPlainScalar(s: ScalarKind): ScalarKind {
  if (s === "ai") return "i32";
  if (s === "af") return "f32";
  return s;
}

function spvIsFloatKind(s: ScalarKind): boolean {
  return s === "f32" || s === "af" || s === "f16";
}

function spvIsSignedKind(s: ScalarKind): boolean {
  return s === "i32" || s === "ai";
}

function spvIsIntegerType(t: Type): boolean {
  const s = scalarKindOf(t);
  return s === "i32" || s === "u32" || s === "ai";
}

function spvIsFloatType(t: Type): boolean {
  const s = scalarKindOf(t);
  return s !== "" && spvIsFloatKind(s);
}

function spvMemberKey(st: StructType, mode: string): string {
  return st.name + "!" + mode;
}

// mode: "p" plain, "l" with host layout, "b" with host layout and the Block decoration.
function spvStructId(w: SpvW, st: StructType, mode: string): number {
  const members: number[] = [];
  for (let i = 0; i < st.members.length; i++) members.push(spvTypeId(w, st.members[i]!.ty, mode !== "p"));
  const made = spvTypeStruct(w.m, spvMemberKey(st, mode), members);
  if (!made.fresh) return made.id;
  spvName(w.m, made.id, st.name + (mode === "p" ? "" : "_" + mode));
  for (let i = 0; i < st.members.length; i++) spvMemberName(w.m, made.id, i, st.members[i]!.name);
  if (mode === "p") return made.id;
  if (mode === "b") spvDecorate(w.m, made.id, DEC_BLOCK, []);
  for (let i = 0; i < st.members.length; i++) {
    const mem = st.members[i]!;
    spvMemberDecorate(w.m, made.id, i, DEC_OFFSET, [mem.offset]);
    if (mem.ty.kind === "matrix") {
      const stride = roundUp(alignOf(vectorType(mem.ty.rows, mem.ty.scalar)), mem.ty.rows * 4);
      if (stride !== 16) spvFail(w, NOWHERE, "matrix member '" + mem.name + "' of '" + st.name + "' has a column stride of " + stride + " bytes; Vulkan uniform buffers need 16");
      spvMemberDecorate(w.m, made.id, i, DEC_COL_MAJOR, []);
      spvMemberDecorate(w.m, made.id, i, DEC_MATRIX_STRIDE, [16]);
    }
  }
  return made.id;
}

function spvTypeId(w: SpvW, t: Type, layout: boolean): number {
  if (t.kind === "scalar") return spvScalarId(w, t.scalar, NOWHERE);
  if (t.kind === "vector") return spvTypeVector(w.m, spvScalarId(w, t.scalar, NOWHERE), t.size);
  if (t.kind === "matrix") {
    const col = spvTypeVector(w.m, spvScalarId(w, t.scalar, NOWHERE), t.rows);
    if (t.cols < 2 || t.cols > 4) spvFail(w, NOWHERE, "unsupported matrix shape");
    spvCapability(w.m, CAP_MATRIX);
    return spvTypeMatrix(w.m, col, t.cols);
  }
  if (t.kind === "array") {
    if (t.count <= 0) {
      spvFail(w, NOWHERE, "runtime-sized arrays are not supported by the SPIR-V writer");
      return w.f32Ty;
    }
    const elem = spvTypeId(w, t.elem, layout);
    const len = spvConstU32(w.m, w.u32Ty, t.count);
    const before = w.m.nextId;
    const id = spvTypeArray(w.m, elem, len, layout ? "l" : "p");
    if (layout && w.m.nextId !== before) spvDecorate(w.m, id, DEC_ARRAY_STRIDE, [arrayStride(t)]);
    return id;
  }
  if (t.kind === "struct") return spvStructId(w, t, layout ? "l" : "p");
  if (t.kind === "texture") return spvImageTypeId(w, t);
  if (t.kind === "sampler") return spvTypeSampler(w.m);
  return w.voidTy;
}

function spvImageTypeId(w: SpvW, t: Extract<Type, { kind: "texture" }>): number {
  if (t.depth || t.multisampled || t.storageFormat !== "") spvFail(w, NOWHERE, "depth, multisampled and storage textures are not supported by the SPIR-V writer");
  let dim = 1;
  let arrayed = false;
  if (t.dim === "1d") {
    dim = 0;
    spvCapability(w.m, CAP_SAMPLED_1D);
  } else if (t.dim === "3d") dim = 2;
  else if (t.dim === "cube") dim = 3;
  else if (t.dim === "2d_array") arrayed = true;
  else if (t.dim === "cube_array") spvFail(w, NOWHERE, "cube array textures are not supported by the SPIR-V writer");
  const sampled = spvScalarId(w, spvPlainScalar(t.sampled), NOWHERE);
  return spvTypeImage(w.m, sampled, dim, arrayed);
}

function spvPtrTo(w: SpvW, storage: number, t: Type, layout: boolean): number {
  return spvTypePointer(w.m, storage, spvTypeId(w, t, layout));
}

// ---- constants -----------------------------------------------------------------------------

function spvScalarConst(w: SpvW, v: number, s: ScalarKind): number {
  if (s === "bool") return spvConstBool(w.m, w.boolTy, v !== 0);
  if (s === "f32" || s === "af") return spvConstF32(w.m, w.f32Ty, v);
  if (s === "u32") return spvConstU32(w.m, w.u32Ty, v);
  return spvConstI32(w.m, w.i32Ty, v);
}

function spvI32Const(w: SpvW, v: number): number {
  return spvConstI32(w.m, w.i32Ty, v);
}

function spvU32Const(w: SpvW, v: number): number {
  return spvConstU32(w.m, w.u32Ty, v);
}

// A constant of scalar kind `s` splatted to the shape of `shape`.
function spvShapedConst(w: SpvW, v: number, s: ScalarKind, shape: Type): number {
  const c = spvScalarConst(w, v, s);
  if (shape.kind !== "vector") return c;
  const parts: number[] = [];
  for (let i = 0; i < shape.size; i++) parts.push(c);
  return spvConstComposite(w.m, spvTypeId(w, shape, false), parts);
}

// ---- value shapes -----------------------------------------------------------------------------

// Widens a scalar value to a vector of the width of `to` (and the scalar kind of the value);
// vectors and matching shapes pass through.
function spvSplat(w: SpvW, id: number, from: Type, to: Type): number {
  if (to.kind !== "vector" || from.kind !== "scalar") return id;
  const parts: number[] = [];
  for (let i = 0; i < to.size; i++) parts.push(id);
  return spvEmitR(w, OP_COMPOSITE_CONSTRUCT, spvTypeId(w, vectorType(to.size, from.scalar), false), parts);
}

function spvVecOf(scalar: ScalarKind, shape: Type): Type {
  if (shape.kind === "vector") return vectorType(shape.size, scalar);
  return scalarType(scalar);
}

// Converts a scalar/vector value between scalar kinds, keeping the shape.
function spvConvertValue(w: SpvW, id: number, from: Type, to: Type): number {
  const fs = spvPlainScalar(scalarKindOf(from) as ScalarKind);
  const ts = spvPlainScalar(scalarKindOf(to) as ScalarKind);
  if (fs === ts) return id;
  const resTy = spvTypeId(w, to, false);
  if (ts === "bool") {
    if (spvIsFloatKind(fs)) return spvEmitR(w, OP_F_UNORD_NOT_EQUAL, resTy, [id, spvShapedConst(w, 0, "f32", from)]);
    return spvEmitR(w, OP_I_NOT_EQUAL, resTy, [id, spvShapedConst(w, 0, fs, from)]);
  }
  if (fs === "bool") return spvEmitR(w, OP_SELECT, resTy, [id, spvShapedConst(w, 1, ts, to), spvShapedConst(w, 0, ts, to)]);
  if (spvIsFloatKind(fs)) return spvEmitR(w, ts === "u32" ? OP_CONVERT_F_TO_U : OP_CONVERT_F_TO_S, resTy, [id]);
  if (spvIsFloatKind(ts)) return spvEmitR(w, fs === "u32" ? OP_CONVERT_U_TO_F : OP_CONVERT_S_TO_F, resTy, [id]);
  return spvEmitR(w, OP_BITCAST, resTy, [id]);
}

function spvExtInst(w: SpvW, resultTy: number, opcode: number, args: number[]): number {
  const ops: number[] = [spvGlslImport(w.m), opcode];
  for (let i = 0; i < args.length; i++) ops.push(args[i]!);
  return spvEmitR(w, OP_EXT_INST, resultTy, ops);
}

// ---- locals and pointers ---------------------------------------------------------------------

function spvFindLocal(w: SpvW, name: string): SpvLocal | null {
  for (let i = w.f.locals.length - 1; i >= 0; i--) {
    if (w.f.locals[i]!.name === name) return w.f.locals[i]!;
  }
  return null;
}

function spvAddLocal(w: SpvW, name: string, value: number, isPtr: boolean): void {
  const l: SpvLocal = { name, value, isPtr };
  w.f.locals.push(l);
}

function spvNewVariable(w: SpvW, t: Type, name: string): number {
  const id = spvNewId(w.m);
  spvInst(w.f.vars, OP_VARIABLE, [spvPtrTo(w, SC_FUNCTION, t, false), id, SC_FUNCTION]);
  if (name !== "") spvName(w.m, id, name);
  return id;
}

function spvGlobalInfo(w: SpvW, g: GlobalVarDecl): SpvGlobalInfo | null {
  for (let i = 0; i < w.globals.length; i++) {
    if (w.globals[i]!.decl === g) return w.globals[i]!;
  }
  return null;
}

function spvMkRef(id: number, ty: Type, layout: boolean, storage: number): SpvRef {
  const r: SpvRef = { id, ty, layout, storage };
  return r;
}

function spvChain(w: SpvW, base: SpvRef, indexId: number, elemTy: Type): SpvRef {
  const id = spvEmitR(w, OP_ACCESS_CHAIN, spvPtrTo(w, base.storage, elemTy, base.layout), [base.id, indexId]);
  return spvMkRef(id, elemTy, base.layout, base.storage);
}

// The element type reached by indexing `t` once.
function spvElementOf(t: Type): Type {
  if (t.kind === "array") return t.elem;
  if (t.kind === "vector") return scalarType(t.scalar);
  if (t.kind === "matrix") return vectorType(t.rows, t.scalar);
  return t;
}

function spvElementCount(t: Type): number {
  if (t.kind === "array") return t.count;
  if (t.kind === "vector") return t.size;
  if (t.kind === "matrix") return t.cols;
  return 0;
}

// Index operand for a dynamic subscript: u32, clamped to the last element.
function spvClampedIndex(w: SpvW, index: Expr, count: number): number {
  if (index.constValue !== undefined) return spvU32Const(w, Math.min(Math.max(index.constValue, 0), count - 1));
  let v = spvEmitExpr(w, index);
  if (spvIsSignedKind(scalarKindOf(index.ty!) as ScalarKind)) v = spvEmitR(w, OP_BITCAST, w.u32Ty, [v]);
  return spvExtInst(w, w.u32Ty, 38, [v, spvU32Const(w, count - 1)]);
}

function spvAddressOf(w: SpvW, e: Expr): SpvRef | null {
  switch (e.kind) {
    case "Ident": {
      const s = e.sym;
      if (s === null) return null;
      if (s.kind === "local" || s.kind === "param") {
        const l = spvFindLocal(w, s.mangled);
        if (l === null || !l.isPtr) return null;
        return spvMkRef(l.value, s.ty, false, SC_FUNCTION);
      }
      if (s.kind === "global") {
        const g = spvGlobalInfo(w, s.decl);
        if (g === null) return null;
        const t = s.decl.ty!;
        if (s.decl.addressSpace === "private") return spvMkRef(g.id, t, false, SC_PRIVATE);
        if (s.decl.addressSpace === "uniform") {
          const base = spvMkRef(g.id, t, true, SC_UNIFORM);
          return g.wrapped ? spvChain(w, base, spvI32Const(w, 0), t) : base;
        }
      }
      return null;
    }
    case "Member": {
      if (e.swizzle.length > 1) return null;
      const base = spvAddressOf(w, e.object);
      if (base === null) return null;
      if (e.swizzle.length === 1) return spvChain(w, base, spvI32Const(w, e.swizzle[0]!), spvElementOf(e.object.ty!));
      const st = e.object.ty! as StructType;
      for (let i = 0; i < st.members.length; i++) {
        if (st.members[i]!.name === e.member) return spvChain(w, base, spvI32Const(w, i), st.members[i]!.ty);
      }
      return null;
    }
    case "Index": {
      const base = spvAddressOf(w, e.object);
      if (base === null) return null;
      const ot = e.object.ty!;
      return spvChain(w, base, spvClampedIndex(w, e.index, spvElementCount(ot)), spvElementOf(ot));
    }
    default:
      return null;
  }
}

// Loads the value a reference points to. Types with host layout are rebuilt member by
// member as the plain (layout-free) type, since the two are distinct SPIR-V types.
function spvLoadRef(w: SpvW, r: SpvRef): number {
  const t = r.ty;
  if (!r.layout || t.kind === "scalar" || t.kind === "vector" || t.kind === "matrix") {
    return spvEmitR(w, OP_LOAD, spvTypeId(w, t, false), [r.id]);
  }
  const parts: number[] = [];
  if (t.kind === "struct") {
    for (let i = 0; i < t.members.length; i++) parts.push(spvLoadRef(w, spvChain(w, r, spvI32Const(w, i), t.members[i]!.ty)));
  } else if (t.kind === "array") {
    for (let i = 0; i < t.count; i++) parts.push(spvLoadRef(w, spvChain(w, r, spvU32Const(w, i), t.elem)));
  }
  return spvEmitR(w, OP_COMPOSITE_CONSTRUCT, spvTypeId(w, t, false), parts);
}

// ---- expressions -----------------------------------------------------------------------------

function spvEmitExpr(w: SpvW, e: Expr): number {
  const ty = e.ty!;
  if (e.constValue !== undefined && ty.kind === "scalar") return spvScalarConst(w, e.constValue, ty.scalar);
  switch (e.kind) {
    case "Lit":
      return spvScalarConst(w, e.value, ty.kind === "scalar" ? ty.scalar : "f32");
    case "Ident":
      return spvEmitIdent(w, e);
    case "Unary":
      return spvEmitUnary(w, e);
    case "Binary":
      return spvEmitBinary(w, e);
    case "Member":
      return spvEmitMember(w, e);
    case "Index":
      return spvEmitIndex(w, e);
    case "Call":
      return spvEmitCall(w, e);
  }
}

function spvEmitIdent(w: SpvW, e: Extract<Expr, { kind: "Ident" }>): number {
  const s = e.sym;
  if (s === null) {
    spvFail(w, e.pos, "unresolved identifier '" + e.name + "'");
    return spvConstNull(w.m, w.f32Ty);
  }
  if (s.kind === "local" || s.kind === "param") {
    const l = spvFindLocal(w, s.mangled);
    if (l === null) {
      spvFail(w, e.pos, "'" + e.name + "' is not available here");
      return spvConstNull(w.m, spvTypeId(w, s.ty, false));
    }
    if (l.isPtr) return spvEmitR(w, OP_LOAD, spvTypeId(w, s.ty, false), [l.value]);
    return l.value;
  }
  if (s.kind === "const") {
    // Module-scope constants are constant expressions: evaluate the initializer here.
    return spvEmitExpr(w, s.decl.init);
  }
  const r = spvAddressOf(w, e);
  if (r === null) {
    spvFail(w, e.pos, "cannot use '" + e.name + "' as a value");
    return spvConstNull(w.m, w.f32Ty);
  }
  return spvLoadRef(w, r);
}

function spvEmitUnary(w: SpvW, e: Extract<Expr, { kind: "Unary" }>): number {
  const ty = e.ty!;
  const v = spvEmitExpr(w, e.operand);
  const resTy = spvTypeId(w, ty, false);
  if (e.op === "-") return spvEmitR(w, spvIsFloatType(ty) ? OP_F_NEGATE : OP_S_NEGATE, resTy, [v]);
  if (e.op === "!") return spvEmitR(w, OP_LOGICAL_NOT, resTy, [v]);
  if (e.op === "~") return spvEmitR(w, OP_NOT, resTy, [v]);
  spvFail(w, e.pos, "unsupported unary operator '" + e.op + "'");
  return v;
}

function spvHasUserCall(e: Expr): boolean {
  switch (e.kind) {
    case "Call": {
      if (e.callKind === "user") return true;
      for (let i = 0; i < e.args.length; i++) if (spvHasUserCall(e.args[i]!)) return true;
      return false;
    }
    case "Unary": return spvHasUserCall(e.operand);
    case "Binary": return spvHasUserCall(e.left) || spvHasUserCall(e.right);
    case "Member": return spvHasUserCall(e.object);
    case "Index": return spvHasUserCall(e.object) || spvHasUserCall(e.index);
    default: return false;
  }
}

function spvEmitShortCircuit(w: SpvW, e: Extract<Expr, { kind: "Binary" }>): number {
  const isAnd = e.op === "&&";
  const l = spvEmitExpr(w, e.left);
  if (!spvHasUserCall(e.right)) {
    const r = spvEmitExpr(w, e.right);
    return spvEmitR(w, isAnd ? OP_LOGICAL_AND : OP_LOGICAL_OR, w.boolTy, [l, r]);
  }
  const rhsLabel = spvNewId(w.m);
  const mergeLabel = spvNewId(w.m);
  spvReviveBlock(w);
  const lhsEnd = w.f.curLabel;
  spvEmit(w, OP_SELECTION_MERGE, [mergeLabel, 0]);
  spvTerminate(w, OP_BRANCH_CONDITIONAL, isAnd ? [l, rhsLabel, mergeLabel] : [l, mergeLabel, rhsLabel]);
  spvLabel(w, rhsLabel);
  const r = spvEmitExpr(w, e.right);
  const rhsEnd = w.f.curLabel;
  spvBranch(w, mergeLabel);
  spvLabel(w, mergeLabel);
  return spvEmitR(w, OP_PHI, w.boolTy, [l, lhsEnd, r, rhsEnd]);
}

function spvEmitBinary(w: SpvW, e: Extract<Expr, { kind: "Binary" }>): number {
  if (e.op === "&&" || e.op === "||") return spvEmitShortCircuit(w, e);
  const a = spvEmitExpr(w, e.left);
  const b = spvEmitExpr(w, e.right);
  return spvBinaryOp(w, e.op, a, e.left.ty!, b, e.right.ty!, e.ty!, e.right.constValue, e.pos);
}

function spvColumnsOf(w: SpvW, m: number, t: Extract<Type, { kind: "matrix" }>): number[] {
  const colTy = spvTypeId(w, spvElementOf(t), false);
  const out: number[] = [];
  for (let i = 0; i < t.cols; i++) out.push(spvEmitR(w, OP_COMPOSITE_EXTRACT, colTy, [m, i]));
  return out;
}

function spvBinaryOp(w: SpvW, op: string, a: number, ta: Type, b: number, tb: Type, resTy: Type, bConst: number | undefined, pos: { line: number; col: number }): number {
  const rid = spvTypeId(w, resTy, false);
  const operandKind = scalarKindOf(ta) as ScalarKind;
  const isFloat = spvIsFloatKind(operandKind);
  const signed = spvIsSignedKind(operandKind);

  // comparisons (operands have the same type)
  if (op === "==" || op === "!=" || op === "<" || op === "<=" || op === ">" || op === ">=") {
    let code = 0;
    if (operandKind === "bool") code = op === "==" ? OP_LOGICAL_EQUAL : OP_LOGICAL_NOT_EQUAL;
    else if (isFloat) {
      code = op === "==" ? OP_F_ORD_EQUAL : op === "!=" ? OP_F_UNORD_NOT_EQUAL : op === "<" ? OP_F_ORD_LESS_THAN : op === "<=" ? OP_F_ORD_LESS_THAN_EQUAL : op === ">" ? OP_F_ORD_GREATER_THAN : OP_F_ORD_GREATER_THAN_EQUAL;
    } else if (op === "==") code = OP_I_EQUAL;
    else if (op === "!=") code = OP_I_NOT_EQUAL;
    else if (signed) code = op === "<" ? OP_S_LESS_THAN : op === "<=" ? OP_S_LESS_THAN_EQUAL : op === ">" ? OP_S_GREATER_THAN : OP_S_GREATER_THAN_EQUAL;
    else code = op === "<" ? OP_U_LESS_THAN : op === "<=" ? OP_U_LESS_THAN_EQUAL : op === ">" ? OP_U_GREATER_THAN : OP_U_GREATER_THAN_EQUAL;
    return spvEmitR(w, code, rid, [a, b]);
  }

  // matrix arithmetic
  if (ta.kind === "matrix" || tb.kind === "matrix") {
    if (op === "*") {
      if (ta.kind === "matrix" && tb.kind === "matrix") return spvEmitR(w, OP_MATRIX_TIMES_MATRIX, rid, [a, b]);
      if (ta.kind === "matrix" && tb.kind === "vector") return spvEmitR(w, OP_MATRIX_TIMES_VECTOR, rid, [a, b]);
      if (ta.kind === "vector" && tb.kind === "matrix") return spvEmitR(w, OP_VECTOR_TIMES_MATRIX, rid, [a, b]);
      if (ta.kind === "matrix") return spvEmitR(w, OP_MATRIX_TIMES_SCALAR, rid, [a, b]);
      return spvEmitR(w, OP_MATRIX_TIMES_SCALAR, rid, [b, a]);
    }
    if ((op === "+" || op === "-") && ta.kind === "matrix" && tb.kind === "matrix") {
      const ca = spvColumnsOf(w, a, ta);
      const cb = spvColumnsOf(w, b, tb);
      const colTy = spvTypeId(w, spvElementOf(ta), false);
      const out: number[] = [];
      for (let i = 0; i < ca.length; i++) out.push(spvEmitR(w, op === "+" ? OP_F_ADD : OP_F_SUB, colTy, [ca[i]!, cb[i]!]));
      return spvEmitR(w, OP_COMPOSITE_CONSTRUCT, rid, out);
    }
    spvFail(w, pos, "unsupported matrix operation '" + op + "'");
    return a;
  }

  if (op === "<<" || op === ">>") {
    const mask = spvShapedConst(w, 31, "u32", tb);
    const amount = spvEmitR(w, OP_BITWISE_AND, spvTypeId(w, tb, false), [b, mask]);
    const shape = ta.kind === "vector" ? ta : tb;
    const code = op === "<<" ? OP_SHIFT_LEFT_LOGICAL : signed ? OP_SHIFT_RIGHT_ARITHMETIC : OP_SHIFT_RIGHT_LOGICAL;
    return spvEmitR(w, code, rid, [spvSplat(w, a, ta, shape), spvSplat(w, amount, tb, shape)]);
  }

  if (op === "&" || op === "|" || op === "^") {
    const sa = spvSplat(w, a, ta, resTy);
    const sb = spvSplat(w, b, tb, resTy);
    if (operandKind === "bool") return spvEmitR(w, op === "&" ? OP_LOGICAL_AND : OP_LOGICAL_OR, rid, [sa, sb]);
    return spvEmitR(w, op === "&" ? OP_BITWISE_AND : op === "|" ? OP_BITWISE_OR : OP_BITWISE_XOR, rid, [sa, sb]);
  }

  // scalar/vector arithmetic
  if (isFloat) {
    if (op === "*" && ta.kind === "vector" && tb.kind === "scalar") return spvEmitR(w, OP_VECTOR_TIMES_SCALAR, rid, [a, b]);
    if (op === "*" && ta.kind === "scalar" && tb.kind === "vector") return spvEmitR(w, OP_VECTOR_TIMES_SCALAR, rid, [b, a]);
    const sa = spvSplat(w, a, ta, resTy);
    const sb = spvSplat(w, b, tb, resTy);
    const code = op === "+" ? OP_F_ADD : op === "-" ? OP_F_SUB : op === "*" ? OP_F_MUL : op === "/" ? OP_F_DIV : OP_F_REM;
    return spvEmitR(w, code, rid, [sa, sb]);
  }
  const sa = spvSplat(w, a, ta, resTy);
  const sb = spvSplat(w, b, tb, resTy);
  if (op === "+") return spvEmitR(w, OP_I_ADD, rid, [sa, sb]);
  if (op === "-") return spvEmitR(w, OP_I_SUB, rid, [sa, sb]);
  if (op === "*") return spvEmitR(w, OP_I_MUL, rid, [sa, sb]);
  // division and remainder: a zero divisor (and MIN / -1) divide by one instead
  const kind = spvPlainScalar(operandKind);
  let divisor = sb;
  const knownSafe = bConst !== undefined && bConst !== 0 && (kind === "u32" || bConst !== -1);
  if (!knownSafe) {
    const boolShape = spvVecOf("bool", resTy);
    const boolId = spvTypeId(w, boolShape, false);
    let bad = spvEmitR(w, OP_I_EQUAL, boolId, [sb, spvShapedConst(w, 0, kind, resTy)]);
    if (kind === "i32") {
      const isMin = spvEmitR(w, OP_I_EQUAL, boolId, [sa, spvShapedConst(w, -2147483648, kind, resTy)]);
      const isNeg1 = spvEmitR(w, OP_I_EQUAL, boolId, [sb, spvShapedConst(w, -1, kind, resTy)]);
      const overflow = spvEmitR(w, OP_LOGICAL_AND, boolId, [isMin, isNeg1]);
      bad = spvEmitR(w, OP_LOGICAL_OR, boolId, [bad, overflow]);
    }
    divisor = spvEmitR(w, OP_SELECT, rid, [bad, spvShapedConst(w, 1, kind, resTy), sb]);
  }
  if (op === "/") return spvEmitR(w, kind === "u32" ? OP_U_DIV : OP_S_DIV, rid, [sa, divisor]);
  return spvEmitR(w, kind === "u32" ? OP_U_MOD : OP_S_REM, rid, [sa, divisor]);
}

function spvEmitMember(w: SpvW, e: Extract<Expr, { kind: "Member" }>): number {
  const ty = e.ty!;
  if (e.swizzle.length > 0) {
    const v = spvEmitExpr(w, e.object);
    if (e.swizzle.length === 1) return spvEmitR(w, OP_COMPOSITE_EXTRACT, spvTypeId(w, ty, false), [v, e.swizzle[0]!]);
    return spvEmitR(w, OP_VECTOR_SHUFFLE, spvTypeId(w, ty, false), [v, v].concat(e.swizzle));
  }
  const r = spvAddressOf(w, e);
  if (r !== null) return spvLoadRef(w, r);
  const st = e.object.ty! as StructType;
  const v = spvEmitExpr(w, e.object);
  for (let i = 0; i < st.members.length; i++) {
    if (st.members[i]!.name === e.member) return spvEmitR(w, OP_COMPOSITE_EXTRACT, spvTypeId(w, ty, false), [v, i]);
  }
  spvFail(w, e.pos, "no member '" + e.member + "'");
  return v;
}

function spvEmitIndex(w: SpvW, e: Extract<Expr, { kind: "Index" }>): number {
  const ty = e.ty!;
  const r = spvAddressOf(w, e);
  if (r !== null) return spvLoadRef(w, r);
  const ot = e.object.ty!;
  const v = spvEmitExpr(w, e.object);
  const count = spvElementCount(ot);
  if (e.index.constValue !== undefined) {
    return spvEmitR(w, OP_COMPOSITE_EXTRACT, spvTypeId(w, ty, false), [v, Math.min(Math.max(e.index.constValue, 0), count - 1)]);
  }
  const idx = spvClampedIndex(w, e.index, count);
  if (ot.kind === "vector") return spvEmitR(w, OP_VECTOR_EXTRACT_DYNAMIC, spvTypeId(w, ty, false), [v, idx]);
  // arrays and matrices held as values: spill to a temporary to index them
  const tmp = spvNewVariable(w, ot, "");
  spvEmit(w, OP_STORE, [tmp, v]);
  const ptr = spvEmitR(w, OP_ACCESS_CHAIN, spvPtrTo(w, SC_FUNCTION, ty, false), [tmp, idx]);
  return spvEmitR(w, OP_LOAD, spvTypeId(w, ty, false), [ptr]);
}

// ---- calls ------------------------------------------------------------------------------------

function spvEmitArgs(w: SpvW, c: CallExpr): number[] {
  const out: number[] = [];
  for (let i = 0; i < c.args.length; i++) out.push(spvEmitExpr(w, c.args[i]!));
  return out;
}

function spvEmitCall(w: SpvW, c: CallExpr): number {
  const ty = c.ty!;
  switch (c.callKind) {
    case "convert": {
      if (c.args.length === 0) return spvConstNull(w.m, spvTypeId(w, ty, false));
      const a = spvEmitExpr(w, c.args[0]!);
      return spvConvertValue(w, a, c.args[0]!.ty!, ty);
    }
    case "vector":
      return spvEmitVectorCtor(w, c);
    case "matrix":
      return spvEmitMatrixCtor(w, c);
    case "array":
    case "struct": {
      if (c.args.length === 0) return spvConstNull(w.m, spvTypeId(w, ty, false));
      return spvEmitR(w, OP_COMPOSITE_CONSTRUCT, spvTypeId(w, ty, false), spvEmitArgs(w, c));
    }
    case "bitcast": {
      const a = spvEmitExpr(w, c.args[0]!);
      if (spvTypeId(w, c.args[0]!.ty!, false) === spvTypeId(w, ty, false)) return a;
      return spvEmitR(w, OP_BITCAST, spvTypeId(w, ty, false), [a]);
    }
    case "user":
      return spvEmitUserCall(w, c);
    default:
      return spvEmitBuiltin(w, c);
  }
}

function spvEmitUserCall(w: SpvW, c: CallExpr): number {
  const fn = c.fn!;
  let index = -1;
  for (let i = 0; i < w.fnDecls.length; i++) if (w.fnDecls[i] === fn) index = i;
  if (index < 0) {
    spvFail(w, c.pos, "call to '" + c.name + "' has no body in this module");
    return spvConstNull(w.m, w.f32Ty);
  }
  const args = spvEmitArgs(w, c);
  const retTy = fn.returnTy === null ? w.voidTy : spvTypeId(w, fn.returnTy, false);
  const operands: number[] = [w.fnIds[index]!];
  for (let i = 0; i < args.length; i++) operands.push(args[i]!);
  return spvEmitR(w, OP_FUNCTION_CALL, retTy, operands);
}

function spvEmitVectorCtor(w: SpvW, c: CallExpr): number {
  const ty = c.ty! as Extract<Type, { kind: "vector" }>;
  const rid = spvTypeId(w, ty, false);
  if (c.args.length === 0) return spvConstNull(w.m, rid);
  const parts: number[] = [];
  for (let i = 0; i < c.args.length; i++) {
    const at = c.args[i]!.ty!;
    const a = spvEmitExpr(w, c.args[i]!);
    const target = spvVecOf(ty.scalar, at);
    parts.push(spvConvertValue(w, a, at, target));
  }
  const first = c.args[0]!.ty!;
  if (c.args.length === 1) {
    if (first.kind === "scalar") return spvSplat(w, parts[0]!, first, ty);
    return parts[0]!;
  }
  return spvEmitR(w, OP_COMPOSITE_CONSTRUCT, rid, parts);
}

function spvEmitMatrixCtor(w: SpvW, c: CallExpr): number {
  const ty = c.ty! as Extract<Type, { kind: "matrix" }>;
  const rid = spvTypeId(w, ty, false);
  if (c.args.length === 0) return spvConstNull(w.m, rid);
  const colTy = spvElementOf(ty);
  const colId = spvTypeId(w, colTy, false);
  const first = c.args[0]!.ty!;
  const vals = spvEmitArgs(w, c);
  if (first.kind === "vector") {
    const cols: number[] = [];
    for (let i = 0; i < vals.length; i++) cols.push(spvConvertValue(w, vals[i]!, c.args[i]!.ty!, colTy));
    return spvEmitR(w, OP_COMPOSITE_CONSTRUCT, rid, cols);
  }
  const cols: number[] = [];
  for (let col = 0; col < ty.cols; col++) {
    const comps: number[] = [];
    for (let row = 0; row < ty.rows; row++) {
      const k = col * ty.rows + row;
      comps.push(spvConvertValue(w, vals[k]!, c.args[k]!.ty!, scalarType(ty.scalar)));
    }
    cols.push(spvEmitR(w, OP_COMPOSITE_CONSTRUCT, colId, comps));
  }
  return spvEmitR(w, OP_COMPOSITE_CONSTRUCT, rid, cols);
}

// GLSL.std.450 opcodes by WGSL built-in: float / signed / unsigned variants (0 = none).
interface SpvGlslEntry {
  name: string;
  f: number;
  s: number;
  u: number;
}

function spvGlslEntry(name: string, f: number, s: number, u: number): SpvGlslEntry {
  const e: SpvGlslEntry = { name, f, s, u };
  return e;
}

const GLSL_TABLE: SpvGlslEntry[] = [
  spvGlslEntry("round", 2, 0, 0),
  spvGlslEntry("trunc", 3, 0, 0),
  spvGlslEntry("abs", 4, 5, 0),
  spvGlslEntry("sign", 6, 7, 0),
  spvGlslEntry("floor", 8, 0, 0),
  spvGlslEntry("ceil", 9, 0, 0),
  spvGlslEntry("fract", 10, 0, 0),
  spvGlslEntry("radians", 11, 0, 0),
  spvGlslEntry("degrees", 12, 0, 0),
  spvGlslEntry("sin", 13, 0, 0),
  spvGlslEntry("cos", 14, 0, 0),
  spvGlslEntry("tan", 15, 0, 0),
  spvGlslEntry("asin", 16, 0, 0),
  spvGlslEntry("acos", 17, 0, 0),
  spvGlslEntry("atan", 18, 0, 0),
  spvGlslEntry("sinh", 19, 0, 0),
  spvGlslEntry("cosh", 20, 0, 0),
  spvGlslEntry("tanh", 21, 0, 0),
  spvGlslEntry("asinh", 22, 0, 0),
  spvGlslEntry("acosh", 23, 0, 0),
  spvGlslEntry("atanh", 24, 0, 0),
  spvGlslEntry("atan2", 25, 0, 0),
  spvGlslEntry("pow", 26, 0, 0),
  spvGlslEntry("exp", 27, 0, 0),
  spvGlslEntry("log", 28, 0, 0),
  spvGlslEntry("exp2", 29, 0, 0),
  spvGlslEntry("log2", 30, 0, 0),
  spvGlslEntry("sqrt", 31, 0, 0),
  spvGlslEntry("inverseSqrt", 32, 0, 0),
  spvGlslEntry("min", 37, 39, 38),
  spvGlslEntry("max", 40, 42, 41),
  spvGlslEntry("clamp", 43, 45, 44),
  spvGlslEntry("mix", 46, 0, 0),
  spvGlslEntry("step", 48, 0, 0),
  spvGlslEntry("smoothstep", 49, 0, 0),
  spvGlslEntry("fma", 50, 0, 0),
  spvGlslEntry("length", 66, 0, 0),
  spvGlslEntry("distance", 67, 0, 0),
  spvGlslEntry("cross", 68, 0, 0),
  spvGlslEntry("normalize", 69, 0, 0),
  spvGlslEntry("reflect", 71, 0, 0),
];

// WGSL leaves plain dpdx/dpdy/fwidth to the implementation (coarse or fine). SPIR-V's plain ops do the same, and
// drivers differ (a coarse one gives every pixel of a 2x2 quad the same derivative, which changes the width of
// every derivative-based anti-aliased edge). Plain derivatives are emitted as the fine ones, which is what the
// Metal backend computes and what the shader model assumes, so the same program gives the same pixels everywhere.
function spvDerivativeOp(name: string, w: SpvW): number {
  spvCapability(w.m, CAP_DERIVATIVE_CONTROL);
  if (name === "dpdx") return OP_DPDX_FINE;
  if (name === "dpdy") return OP_DPDY_FINE;
  if (name === "fwidth") return OP_FWIDTH_FINE;
  if (name === "dpdxCoarse") return OP_DPDX_COARSE;
  if (name === "dpdxFine") return OP_DPDX_FINE;
  if (name === "dpdyCoarse") return OP_DPDY_COARSE;
  if (name === "dpdyFine") return OP_DPDY_FINE;
  if (name === "fwidthCoarse") return OP_FWIDTH_COARSE;
  return OP_FWIDTH_FINE;
}

function spvEmitBuiltin(w: SpvW, c: CallExpr): number {
  const name = c.name;
  const ty = c.ty!;
  const rid = spvTypeId(w, ty, false);
  if (name === "textureSample" || name === "textureSampleLevel") return spvEmitTextureSample(w, c, name === "textureSampleLevel");
  if (name === "textureLoad") return spvEmitTextureLoad(w, c);
  if (name === "textureDimensions") return spvEmitTextureDimensions(w, c);
  if (name === "textureNumLevels") {
    spvCapability(w.m, CAP_IMAGE_QUERY);
    return spvEmitR(w, OP_IMAGE_QUERY_LEVELS, w.u32Ty, [spvLoadResource(w, c.args[0]!)]);
  }
  const a = spvEmitArgs(w, c);
  const argTy = c.args.length > 0 ? c.args[0]!.ty! : ty;
  const kind = scalarKindOf(argTy) as ScalarKind;

  if (name === "dpdx" || name === "dpdy" || name === "fwidth" || name === "dpdxCoarse" || name === "dpdxFine" || name === "dpdyCoarse" || name === "dpdyFine" || name === "fwidthCoarse" || name === "fwidthFine") {
    return spvEmitR(w, spvDerivativeOp(name, w), rid, [a[0]!]);
  }
  if (name === "all" || name === "any") {
    if (argTy.kind === "scalar") return a[0]!;
    return spvEmitR(w, name === "all" ? OP_ALL : OP_ANY, w.boolTy, [a[0]!]);
  }
  if (name === "select") {
    // select(f, t, cond)
    const cond = spvSplat(w, a[2]!, c.args[2]!.ty!, ty);
    return spvEmitR(w, OP_SELECT, rid, [cond, a[1]!, a[0]!]);
  }
  if (name === "transpose") return spvEmitR(w, OP_TRANSPOSE, rid, [a[0]!]);
  if (name === "saturate") return spvExtInst(w, rid, 43, [a[0]!, spvShapedConst(w, 0, "f32", ty), spvShapedConst(w, 1, "f32", ty)]);
  if (name === "dot") {
    if (spvIsFloatKind(kind)) return spvEmitR(w, OP_DOT, w.f32Ty, [a[0]!, a[1]!]);
    // integer vectors have no OpDot in Vulkan 1.0: multiply and add the lanes
    const vt = argTy as Extract<Type, { kind: "vector" }>;
    const laneTy = spvScalarId(w, spvPlainScalar(vt.scalar), c.pos);
    let sum = 0;
    for (let i = 0; i < vt.size; i++) {
      const x = spvEmitR(w, OP_COMPOSITE_EXTRACT, laneTy, [a[0]!, i]);
      const y = spvEmitR(w, OP_COMPOSITE_EXTRACT, laneTy, [a[1]!, i]);
      const prod = spvEmitR(w, OP_I_MUL, laneTy, [x, y]);
      sum = i === 0 ? prod : spvEmitR(w, OP_I_ADD, laneTy, [sum, prod]);
    }
    return sum;
  }
  if (name === "length" && argTy.kind === "scalar") return spvExtInst(w, rid, 4, [a[0]!]);
  if (name === "abs" && kind === "u32") return a[0]!;
  if (name === "mix") {
    const t = spvSplat(w, a[2]!, c.args[2]!.ty!, ty);
    return spvExtInst(w, rid, 46, [a[0]!, a[1]!, t]);
  }

  for (let i = 0; i < GLSL_TABLE.length; i++) {
    const g = GLSL_TABLE[i]!;
    if (g.name !== name) continue;
    let op = g.f;
    if (!spvIsFloatKind(kind)) op = kind === "u32" ? g.u : g.s;
    if (op === 0) break;
    return spvExtInst(w, rid, op, a);
  }
  spvFail(w, c.pos, "built-in '" + name + "' is not supported by the SPIR-V writer");
  return spvConstNull(w.m, rid);
}

// The image or sampler a texture built-in names: always a module-scope resource.
function spvLoadResource(w: SpvW, e: Expr): number {
  if (e.kind === "Ident" && e.sym !== null && e.sym.kind === "global") {
    const g = spvGlobalInfo(w, e.sym.decl);
    if (g !== null) return spvEmitR(w, OP_LOAD, spvTypeId(w, e.sym.decl.ty!, false), [g.id]);
  }
  spvFail(w, e.pos, "textures and samplers must be module-scope bindings in the SPIR-V writer");
  return spvConstNull(w.m, w.f32Ty);
}

function spvTextureOf(c: CallExpr): Extract<Type, { kind: "texture" }> {
  return c.args[0]!.ty! as Extract<Type, { kind: "texture" }>;
}

function spvIsArrayedDim(dim: string): boolean {
  return dim === "2d_array" || dim === "cube_array";
}

// Coordinates, with the array layer folded in as the last component.
function spvTextureCoords(w: SpvW, c: CallExpr, coordIndex: number, asFloat: boolean): { id: number; next: number } {
  const t = spvTextureOf(c);
  const coord = spvEmitExpr(w, c.args[coordIndex]!);
  if (!spvIsArrayedDim(t.dim)) return { id: coord, next: coordIndex + 1 };
  const layer = spvEmitExpr(w, c.args[coordIndex + 1]!);
  const coordTy = c.args[coordIndex]!.ty! as Extract<Type, { kind: "vector" }>;
  const layerTy = c.args[coordIndex + 1]!.ty!;
  const comp = asFloat ? scalarType("f32") : scalarType(spvPlainScalar(coordTy.scalar));
  const layerConverted = spvConvertValue(w, layer, layerTy, comp);
  const full = vectorType(coordTy.size + 1, spvPlainScalar(coordTy.scalar));
  const id = spvEmitR(w, OP_COMPOSITE_CONSTRUCT, spvTypeId(w, full, false), [coord, layerConverted]);
  return { id, next: coordIndex + 2 };
}

function spvEmitTextureSample(w: SpvW, c: CallExpr, level: boolean): number {
  const image = spvLoadResource(w, c.args[0]!);
  const sampler = spvLoadResource(w, c.args[1]!);
  const t = spvTextureOf(c);
  const sampledTy = spvTypeSampledImage(w.m, spvTypeId(w, t, false));
  const combined = spvEmitR(w, OP_SAMPLED_IMAGE, sampledTy, [image, sampler]);
  const coords = spvTextureCoords(w, c, 2, true);
  const resTy = spvTypeId(w, c.ty!, false);
  if (!level) return spvEmitR(w, OP_IMAGE_SAMPLE_IMPLICIT_LOD, resTy, [combined, coords.id]);
  const lod = spvEmitExpr(w, c.args[coords.next]!);
  return spvEmitR(w, OP_IMAGE_SAMPLE_EXPLICIT_LOD, resTy, [combined, coords.id, 2, lod]);
}

function spvEmitTextureLoad(w: SpvW, c: CallExpr): number {
  const image = spvLoadResource(w, c.args[0]!);
  const coords = spvTextureCoords(w, c, 1, false);
  const lod = spvEmitExpr(w, c.args[coords.next]!);
  return spvEmitR(w, OP_IMAGE_FETCH, spvTypeId(w, c.ty!, false), [image, coords.id, 2, lod]);
}

function spvEmitTextureDimensions(w: SpvW, c: CallExpr): number {
  spvCapability(w.m, CAP_IMAGE_QUERY);
  const image = spvLoadResource(w, c.args[0]!);
  const lod = c.args.length > 1 ? spvEmitExpr(w, c.args[1]!) : spvU32Const(w, 0);
  const lodTy = c.args.length > 1 ? c.args[1]!.ty! : scalarType("u32");
  const lodU = spvConvertValue(w, lod, lodTy, scalarType("u32"));
  return spvEmitR(w, OP_IMAGE_QUERY_SIZE_LOD, spvTypeId(w, c.ty!, false), [image, lodU]);
}

// ---- statements -------------------------------------------------------------------------------

function spvEmitBlock(w: SpvW, stmts: Stmt[]): void {
  for (let i = 0; i < stmts.length; i++) spvEmitStmt(w, stmts[i]!);
}

function spvEmitStmt(w: SpvW, s: Stmt): void {
  switch (s.kind) {
    case "Block":
      spvEmitBlock(w, s.stmts);
      return;
    case "Decl": {
      const sym = s.sym!;
      if (sym.kind !== "local") return;
      const ty = s.ty!;
      if (s.declKind === "const" && ty.kind === "scalar" && (ty.scalar === "ai" || ty.scalar === "af")) return;
      if (s.declKind === "var") {
        const v = spvNewVariable(w, ty, sym.name);
        const init = s.init === null ? spvConstNull(w.m, spvTypeId(w, ty, false)) : spvEmitExpr(w, s.init);
        spvEmit(w, OP_STORE, [v, init]);
        spvAddLocal(w, sym.mangled, v, true);
      } else {
        spvAddLocal(w, sym.mangled, spvEmitExpr(w, s.init!), false);
      }
      return;
    }
    case "Assign": {
      if (s.lhs === null) {
        spvEmitExpr(w, s.rhs);
        return;
      }
      const target = spvAddressOf(w, s.lhs);
      if (target === null) {
        spvFail(w, s.pos, "cannot assign to this expression in the SPIR-V writer");
        return;
      }
      if (s.op === "=") {
        spvEmit(w, OP_STORE, [target.id, spvEmitExpr(w, s.rhs)]);
        return;
      }
      const current = spvLoadRef(w, target);
      const rhs = spvEmitExpr(w, s.rhs);
      const bop = s.op.slice(0, s.op.length - 1);
      const lt = s.lhs.ty!;
      spvEmit(w, OP_STORE, [target.id, spvBinaryOp(w, bop, current, lt, rhs, s.rhs.ty!, lt, s.rhs.constValue, s.pos)]);
      return;
    }
    case "IncDec": {
      const target = spvAddressOf(w, s.target);
      if (target === null) {
        spvFail(w, s.pos, "cannot modify this expression in the SPIR-V writer");
        return;
      }
      const lt = s.target.ty!;
      const current = spvLoadRef(w, target);
      const one = spvScalarConst(w, 1, scalarKindOf(lt) as ScalarKind);
      spvEmit(w, OP_STORE, [target.id, spvBinaryOp(w, s.op === "++" ? "+" : "-", current, lt, one, lt, lt, 1, s.pos)]);
      return;
    }
    case "CallStmt":
      spvEmitExpr(w, s.call);
      return;
    case "If":
      spvEmitIf(w, s);
      return;
    case "For":
      spvEmitFor(w, s);
      return;
    case "While":
      spvEmitLoop(w, s.cond, null, s.body.stmts);
      return;
    case "Switch":
      spvEmitSwitch(w, s);
      return;
    case "Break":
      if (w.f.breaks.length === 0) spvFail(w, s.pos, "'break' outside a loop or switch");
      else spvBranch(w, w.f.breaks[w.f.breaks.length - 1]!);
      return;
    case "Continue":
      if (w.f.continues.length === 0) spvFail(w, s.pos, "'continue' outside a loop");
      else spvBranch(w, w.f.continues[w.f.continues.length - 1]!);
      return;
    case "Discard":
      spvTerminate(w, OP_KILL, []);
      return;
    case "Return":
      if (s.value === null) spvTerminate(w, OP_RETURN, []);
      else spvTerminate(w, OP_RETURN_VALUE, [spvEmitExpr(w, s.value)]);
      return;
  }
}

function spvEmitIf(w: SpvW, s: Extract<Stmt, { kind: "If" }>): void {
  const cond = spvEmitExpr(w, s.cond);
  const thenLabel = spvNewId(w.m);
  const mergeLabel = spvNewId(w.m);
  const elseLabel = s.else === null ? mergeLabel : spvNewId(w.m);
  spvEmit(w, OP_SELECTION_MERGE, [mergeLabel, 0]);
  spvTerminate(w, OP_BRANCH_CONDITIONAL, [cond, thenLabel, elseLabel]);
  spvLabel(w, thenLabel);
  spvEmitBlock(w, s.then.stmts);
  if (!w.f.terminated) spvBranch(w, mergeLabel);
  if (s.else !== null) {
    spvLabel(w, elseLabel);
    spvEmitStmt(w, s.else);
    if (!w.f.terminated) spvBranch(w, mergeLabel);
  }
  spvLabel(w, mergeLabel);
}

function spvEmitFor(w: SpvW, s: Extract<Stmt, { kind: "For" }>): void {
  if (s.init !== null) spvEmitStmt(w, s.init);
  spvEmitLoop(w, s.cond, s.update, s.body.stmts);
}

function spvEmitLoop(w: SpvW, cond: Expr | null, update: Stmt | null, body: Stmt[]): void {
  const header = spvNewId(w.m);
  const condLabel = spvNewId(w.m);
  const bodyLabel = spvNewId(w.m);
  const contLabel = spvNewId(w.m);
  const mergeLabel = spvNewId(w.m);
  spvBranch(w, header);
  spvLabel(w, header);
  spvEmit(w, OP_LOOP_MERGE, [mergeLabel, contLabel, 0]);
  spvTerminate(w, OP_BRANCH, [condLabel]);
  spvLabel(w, condLabel);
  if (cond === null) {
    spvBranch(w, bodyLabel);
  } else {
    const c = spvEmitExpr(w, cond);
    spvTerminate(w, OP_BRANCH_CONDITIONAL, [c, bodyLabel, mergeLabel]);
  }
  spvLabel(w, bodyLabel);
  w.f.breaks.push(mergeLabel);
  w.f.continues.push(contLabel);
  spvEmitBlock(w, body);
  w.f.breaks.pop();
  w.f.continues.pop();
  if (!w.f.terminated) spvBranch(w, contLabel);
  spvLabel(w, contLabel);
  if (update !== null) spvEmitStmt(w, update);
  if (!w.f.terminated) spvBranch(w, header);
  spvLabel(w, mergeLabel);
}

function spvEmitSwitch(w: SpvW, s: Extract<Stmt, { kind: "Switch" }>): void {
  const selector = spvEmitExpr(w, s.selector);
  const mergeLabel = spvNewId(w.m);
  const labels: number[] = [];
  let defaultLabel = mergeLabel;
  const operands: number[] = [selector, 0];
  for (let i = 0; i < s.cases.length; i++) {
    const c = s.cases[i]!;
    const label = spvNewId(w.m);
    labels.push(label);
    if (c.isDefault) defaultLabel = label;
    for (let k = 0; k < c.selectors.length; k++) {
      const sel = c.selectors[k]!;
      if (sel.constValue === undefined) {
        spvFail(w, sel.pos, "'switch' selectors must be constants in the SPIR-V writer");
        continue;
      }
      operands.push(sel.constValue < 0 ? sel.constValue + 4294967296 : sel.constValue);
      operands.push(label);
    }
  }
  operands[1] = defaultLabel;
  spvEmit(w, OP_SELECTION_MERGE, [mergeLabel, 0]);
  spvTerminate(w, OP_SWITCH, operands);
  w.f.breaks.push(mergeLabel);
  for (let i = 0; i < s.cases.length; i++) {
    spvLabel(w, labels[i]!);
    spvEmitBlock(w, s.cases[i]!.body.stmts);
    if (!w.f.terminated) spvBranch(w, mergeLabel);
  }
  w.f.breaks.pop();
  spvLabel(w, mergeLabel);
}

// ---- functions --------------------------------------------------------------------------------

function spvFnIndex(w: SpvW, f: FnDecl): number {
  for (let i = 0; i < w.fnDecls.length; i++) if (w.fnDecls[i] === f) return i;
  return -1;
}

function spvEmitFunction(w: SpvW, f: FnDecl): void {
  const id = w.fnIds[spvFnIndex(w, f)]!;
  const isVoid = f.returnTy === null;
  w.f = spvNewFnState(isVoid);
  const retTy = isVoid ? w.voidTy : spvTypeId(w, f.returnTy!, false);
  const paramTys: number[] = [];
  for (let i = 0; i < f.params.length; i++) paramTys.push(spvTypeId(w, f.params[i]!.ty!, false));
  const fnTy = spvTypeFunction(w.m, retTy, paramTys);
  // The entry function and the stage entry point (named after it) must not share a name: SPIRV-Cross,
  // MoltenVK and others spvEmit both under their OpName.
  spvName(w.m, id, f.stage === "" ? f.mangled : f.mangled + "_impl");
  const header: number[] = [];
  spvInst(header, OP_FUNCTION, [retTy, id, 0, fnTy]);
  for (let i = 0; i < f.params.length; i++) {
    const p = f.params[i]!;
    const pid = spvNewId(w.m);
    spvInst(header, OP_FUNCTION_PARAMETER, [paramTys[i]!, pid]);
    const sym = p.sym!;
    spvAddLocal(w, sym.kind === "param" ? sym.mangled : p.name, pid, false);
  }
  const entryLabel = spvNewId(w.m);
  spvInst(header, OP_LABEL, [entryLabel]);
  w.f.curLabel = entryLabel;
  spvEmitBlock(w, f.body.stmts);
  if (!w.f.terminated) {
    if (isVoid) spvInst(w.f.body, OP_RETURN, []);
    else spvInst(w.f.body, OP_UNREACHABLE, []);
  }
  spvFinishFunction(w, header);
}

function spvFinishFunction(w: SpvW, header: number[]): void {
  const out = w.m.funcWords;
  for (let i = 0; i < header.length; i++) out.push(header[i]!);
  for (let i = 0; i < w.f.vars.length; i++) out.push(w.f.vars[i]!);
  for (let i = 0; i < w.f.body.length; i++) out.push(w.f.body[i]!);
  spvInst(out, OP_FUNCTION_END, []);
}

// ---- stage interface ----------------------------------------------------------------------------

interface SpvIo {
  info: IoInfo;
  varId: number;
  // The value type the WGSL code sees (differs from the variable's for sample_mask).
  ty: Type;
  isArrayWrapped: boolean;
}

function spvAttrIo(attrs: { name: string; args: Expr[] }[]): { loc: number; builtin: string; interp: string; samp: string } {
  let loc = -1;
  let builtin = "";
  let interp = "";
  let samp = "";
  for (let k = 0; k < attrs.length; k++) {
    const a = attrs[k]!;
    if (a.name === "location") loc = a.args[0]!.constValue as number;
    else if (a.name === "builtin") builtin = (a.args[0] as Extract<Expr, { kind: "Ident" }>).name;
    else if (a.name === "interpolate") {
      interp = (a.args[0] as Extract<Expr, { kind: "Ident" }>).name;
      if (a.args.length > 1) samp = (a.args[1] as Extract<Expr, { kind: "Ident" }>).name;
    }
  }
  return { loc, builtin, interp, samp };
}

function spvBuiltinNumber(w: SpvW, b: string, input: boolean): number {
  switch (b) {
    case "position": return input ? 15 : 0;
    case "vertex_index": return 42;
    case "instance_index": return 43;
    case "front_facing": return 17;
    case "sample_index":
      spvCapability(w.m, CAP_SAMPLE_RATE_SHADING);
      return 18;
    case "sample_mask": return 20;
    case "frag_depth": return 22;
    default: return -1;
  }
}

function spvMakeIoVariable(w: SpvW, info: IoInfo, input: boolean, name: string): SpvIo {
  const storage = input ? SC_INPUT : SC_OUTPUT;
  const ty = info.type;
  let wrapped = false;
  if (info.builtin === "sample_mask") {
    wrapped = true;
  }
  let valueId = spvTypeId(w, ty, false);
  if (wrapped) {
    valueId = spvTypeArray(w.m, w.u32Ty, spvU32Const(w, 1), "p");
  }
  const ptr = spvTypePointer(w.m, storage, valueId);
  const id = spvGlobalVariable(w.m, ptr, storage);
  spvName(w.m, id, name);
  if (info.builtin !== "") {
    const b = spvBuiltinNumber(w, info.builtin, input);
    if (b < 0) spvFail(w, NOWHERE, "unsupported built-in '" + info.builtin + "'");
    spvDecorate(w.m, id, DEC_BUILTIN, [b]);
    // Integer fragment inputs (sample_index, sample_mask) must be flat in Vulkan.
    if (w.stage === "fragment" && input && spvIsIntegerType(ty)) spvDecorate(w.m, id, DEC_FLAT, []);
  } else {
    spvDecorate(w.m, id, DEC_LOCATION, [info.location]);
    if (ty.kind === "matrix" || ty.kind === "array" || ty.kind === "struct") spvFail(w, NOWHERE, "matrix, array and struct stage IO is not supported by the SPIR-V writer");
    const needsFlat = info.interpolation === "flat" || spvIsIntegerType(ty) || scalarKindOf(ty) === "bool";
    // Interpolation applies to fragment inputs and the vertex outputs feeding them.
    if ((w.stage === "fragment" && input) || (w.stage === "vertex" && !input)) {
      if (needsFlat) spvDecorate(w.m, id, DEC_FLAT, []);
      else if (info.interpolation === "linear") spvDecorate(w.m, id, DEC_NO_PERSPECTIVE, []);
      if (!needsFlat && info.sampling === "centroid") spvDecorate(w.m, id, DEC_CENTROID, []);
      if (!needsFlat && info.sampling === "sample") {
        spvDecorate(w.m, id, DEC_SAMPLE, []);
        spvCapability(w.m, CAP_SAMPLE_RATE_SHADING);
      }
    }
  }
  const io: SpvIo = { info, varId: id, ty, isArrayWrapped: wrapped };
  return io;
}

function spvIoInfo(name: string, ty: Type, location: number, builtin: string, interpolation: string, sampling: string): IoInfo {
  const i: IoInfo = { name, type: ty, location, builtin, interpolation, sampling };
  return i;
}

function spvLoadIo(w: SpvW, io: SpvIo): number {
  if (!io.isArrayWrapped) return spvEmitR(w, OP_LOAD, spvTypeId(w, io.ty, false), [io.varId]);
  const arr = spvEmitR(w, OP_LOAD, spvTypeArray(w.m, w.u32Ty, spvU32Const(w, 1), "p"), [io.varId]);
  return spvEmitR(w, OP_COMPOSITE_EXTRACT, w.u32Ty, [arr, 0]);
}

function spvStoreIo(w: SpvW, io: SpvIo, value: number): void {
  if (!io.isArrayWrapped) {
    spvEmit(w, OP_STORE, [io.varId, value]);
    return;
  }
  const arrTy = spvTypeArray(w.m, w.u32Ty, spvU32Const(w, 1), "p");
  spvEmit(w, OP_STORE, [io.varId, spvEmitR(w, OP_COMPOSITE_CONSTRUCT, arrTy, [value])]);
}

// ---- module -----------------------------------------------------------------------------------

function spvCollectFns(f: FnDecl, out: FnDecl[]): void {
  if (out.indexOf(f) >= 0) return;
  for (let i = 0; i < f.calls.length; i++) spvCollectFns(f.calls[i]!, out);
  out.push(f);
}

function spvResourceKindOf(g: GlobalVarDecl): ResourceInfo["kind"] {
  const t = g.ty!;
  if (t.kind === "texture") return "texture";
  if (t.kind === "sampler") return t.comparison ? "comparison-sampler" : "sampler";
  return "uniform-buffer";
}

function spvDeclareGlobal(w: SpvW, g: GlobalVarDecl): void {
  const t = g.ty!;
  let id = 0;
  let wrapped = false;
  if (g.addressSpace === "private") {
    const ptr = spvPtrTo(w, SC_PRIVATE, t, false);
    id = spvGlobalVariable(w.m, ptr, SC_PRIVATE);
  } else if (g.addressSpace === "uniform") {
    let blockTy = 0;
    if (t.kind === "struct") {
      blockTy = spvStructId(w, t, "b");
    } else {
      wrapped = true;
      const member = spvTypeId(w, t, true);
      const made = spvTypeStruct(w.m, "wrap:" + typeToString(t), [member]);
      blockTy = made.id;
      if (made.fresh) {
        spvDecorate(w.m, blockTy, DEC_BLOCK, []);
        spvMemberDecorate(w.m, blockTy, 0, DEC_OFFSET, [0]);
        spvName(w.m, blockTy, "wrap");
      }
    }
    id = spvGlobalVariable(w.m, spvTypePointer(w.m, SC_UNIFORM, blockTy), SC_UNIFORM);
    spvDecorate(w.m, id, DEC_DESCRIPTOR_SET, [g.group]);
    spvDecorate(w.m, id, DEC_BINDING, [g.binding]);
  } else if (g.group >= 0 && (t.kind === "texture" || t.kind === "sampler")) {
    if (t.kind === "sampler" && t.comparison) spvFail(w, g.pos, "comparison samplers are not supported by the SPIR-V writer");
    id = spvGlobalVariable(w.m, spvPtrTo(w, SC_UNIFORM_CONSTANT, t, false), SC_UNIFORM_CONSTANT);
    spvDecorate(w.m, id, DEC_DESCRIPTOR_SET, [g.group]);
    spvDecorate(w.m, id, DEC_BINDING, [g.binding]);
  } else {
    spvFail(w, g.pos, "unsupported module-scope variable '" + g.name + "'");
    return;
  }
  spvName(w.m, id, g.name);
  const info: SpvGlobalInfo = { decl: g, id, wrapped };
  w.globals.push(info);
}

export function writeSpirv(checked: CheckedModule, entryName: string): SpirvResult {
  const m = spvNewModule();
  const w: SpvW = {
    m,
    checked,
    diags: [],
    f: spvNewFnState(true),
    voidTy: 0,
    boolTy: 0,
    i32Ty: 0,
    u32Ty: 0,
    f32Ty: 0,
    stage: "",
    globals: [],
    fnDecls: [],
    fnIds: [],
  };
  for (let i = 0; i < checked.diagnostics.length; i++) {
    if (checked.diagnostics[i]!.severity === "error") return { ok: false, words: [], entryPoint: null, diagnostics: checked.diagnostics };
  }
  let entry: FnDecl | null = null;
  for (let i = 0; i < checked.fns.length; i++) {
    if (checked.fns[i]!.name === entryName && checked.fns[i]!.stage !== "") entry = checked.fns[i]!;
  }
  if (entry === null) {
    spvFail(w, NOWHERE, "no entry point named '" + entryName + "'");
    return { ok: false, words: [], entryPoint: null, diagnostics: w.diags };
  }
  if (entry.stage !== "vertex" && entry.stage !== "fragment") {
    spvFail(w, entry.pos, "the SPIR-V writer supports vertex and fragment entry points only");
    return { ok: false, words: [], entryPoint: null, diagnostics: w.diags };
  }
  w.stage = entry.stage;
  spvCapability(m, CAP_SHADER);
  w.voidTy = spvTypeVoid(m);
  w.boolTy = spvTypeBool(m);
  w.i32Ty = spvTypeInt(m, true);
  w.u32Ty = spvTypeInt(m, false);
  w.f32Ty = spvTypeFloat(m);

  // globals the entry point reaches (resources and private variables)
  const used: GlobalVarDecl[] = [];
  for (let i = 0; i < checked.globals.length; i++) {
    const g = checked.globals[i]!;
    if ((g.group >= 0 || g.addressSpace === "private") && entry.usedGlobals.indexOf(g) >= 0) used.push(g);
  }
  for (let i = 0; i < used.length; i++) spvDeclareGlobal(w, used[i]!);

  // functions: helpers first, the entry function last, as plain functions
  const fns: FnDecl[] = [];
  spvCollectFns(entry, fns);
  for (let i = 0; i < fns.length; i++) {
    w.fnDecls.push(fns[i]!);
    w.fnIds.push(spvNewId(m));
  }
  for (let i = 0; i < fns.length; i++) spvEmitFunction(w, fns[i]!);

  // the stage wrapper
  const mainId = spvNewId(m);
  w.f = spvNewFnState(true);
  const inputs: SpvIo[] = [];
  const outputs: SpvIo[] = [];
  const inputInfos: IoInfo[] = [];
  const outputInfos: IoInfo[] = [];
  const argValues: number[] = [];
  const mainHeader: number[] = [];
  spvInst(mainHeader, OP_FUNCTION, [w.voidTy, mainId, 0, spvTypeFunction(m, w.voidTy, [])]);
  const mainLabel = spvNewId(m);
  spvInst(mainHeader, OP_LABEL, [mainLabel]);
  w.f.curLabel = mainLabel;
  spvName(m, mainId, entry.name + "_main");

  // private variables start from their initializers
  for (let i = 0; i < w.globals.length; i++) {
    const g = w.globals[i]!;
    if (g.decl.addressSpace !== "private") continue;
    const init = g.decl.init === null ? spvConstNull(m, spvTypeId(w, g.decl.ty!, false)) : spvEmitExpr(w, g.decl.init);
    spvEmit(w, OP_STORE, [g.id, init]);
  }

  for (let i = 0; i < entry.params.length; i++) {
    const p = entry.params[i]!;
    const a = spvAttrIo(p.attrs);
    const pty = p.ty!;
    if (a.loc >= 0 || a.builtin !== "") {
      const info = spvIoInfo(p.name, pty, a.loc, a.builtin, a.interp, a.samp);
      inputInfos.push(info);
      const io = spvMakeIoVariable(w, info, true, p.name);
      inputs.push(io);
      argValues.push(spvLoadIo(w, io));
    } else {
      const st = pty as StructType;
      const parts: number[] = [];
      for (let k = 0; k < st.members.length; k++) {
        const mem = st.members[k]!;
        const info = spvIoInfo(mem.name, mem.ty, mem.location, mem.builtin, mem.interpolation, mem.sampling);
        inputInfos.push(info);
        const io = spvMakeIoVariable(w, info, true, p.name + "_" + mem.name);
        inputs.push(io);
        parts.push(spvLoadIo(w, io));
      }
      argValues.push(spvEmitR(w, OP_COMPOSITE_CONSTRUCT, spvTypeId(w, pty, false), parts));
    }
  }

  const retTy = entry.returnTy;
  const entryId = w.fnIds[spvFnIndex(w, entry)]!;
  const callOps: number[] = [entryId];
  for (let i = 0; i < argValues.length; i++) callOps.push(argValues[i]!);
  if (retTy === null) {
    spvEmitR(w, OP_FUNCTION_CALL, w.voidTy, callOps);
  } else {
    const result = spvEmitR(w, OP_FUNCTION_CALL, spvTypeId(w, retTy, false), callOps);
    const r = spvAttrIo(entry.returnAttrs);
    if (r.loc >= 0 || r.builtin !== "") {
      const info = spvIoInfo("result", retTy, r.loc, r.builtin, r.interp, r.samp);
      outputInfos.push(info);
      const io = spvMakeIoVariable(w, info, false, "result");
      outputs.push(io);
      spvStoreIo(w, io, result);
    } else {
      const st = retTy as StructType;
      for (let k = 0; k < st.members.length; k++) {
        const mem = st.members[k]!;
        const info = spvIoInfo(mem.name, mem.ty, mem.location, mem.builtin, mem.interpolation, mem.sampling);
        outputInfos.push(info);
        const io = spvMakeIoVariable(w, info, false, "out_" + mem.name);
        outputs.push(io);
        spvStoreIo(w, io, spvEmitR(w, OP_COMPOSITE_EXTRACT, spvTypeId(w, mem.ty, false), [result, k]));
      }
    }
  }
  if (!w.f.terminated) spvInst(w.f.body, OP_RETURN, []);
  spvFinishFunction(w, mainHeader);

  // entry point declaration
  const epOps: number[] = [entry.stage === "vertex" ? EXEC_VERTEX : EXEC_FRAGMENT, mainId];
  const nameWords = spvString(entry.name);
  for (let i = 0; i < nameWords.length; i++) epOps.push(nameWords[i]!);
  for (let i = 0; i < inputs.length; i++) epOps.push(inputs[i]!.varId);
  for (let i = 0; i < outputs.length; i++) epOps.push(outputs[i]!.varId);
  spvInst(m.entryPointWords, OP_ENTRY_POINT, epOps);
  if (entry.stage === "fragment") {
    spvInst(m.execModeWords, OP_EXECUTION_MODE, [mainId, MODE_ORIGIN_UPPER_LEFT]);
    for (let i = 0; i < outputs.length; i++) {
      if (outputs[i]!.info.builtin === "frag_depth") spvInst(m.execModeWords, OP_EXECUTION_MODE, [mainId, MODE_DEPTH_REPLACING]);
    }
  }

  const resources: ResourceInfo[] = [];
  for (let i = 0; i < w.globals.length; i++) {
    const g = w.globals[i]!.decl;
    if (g.group < 0) continue;
    const kind = spvResourceKindOf(g);
    const r: ResourceInfo = {
      name: g.name,
      group: g.group,
      binding: g.binding,
      kind,
      type: g.ty!,
      slot: g.binding,
      byteSize: kind === "uniform-buffer" ? wgslSizeOf(g.ty!) : 0,
    };
    resources.push(r);
  }
  const ep: EntryPointInfo = {
    name: entry.name,
    targetName: entry.name,
    stage: entry.stage,
    inputs: inputInfos,
    outputs: outputInfos,
    resources,
  };
  let ok = true;
  for (let i = 0; i < w.diags.length; i++) if (w.diags[i]!.severity === "error") ok = false;
  if (!ok) return { ok: false, words: [], entryPoint: null, diagnostics: w.diags };
  return { ok: true, words: spvFinish(m, 0), entryPoint: ep, diagnostics: w.diags };
}
