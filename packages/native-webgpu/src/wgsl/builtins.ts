// Typing of WGSL value constructors and built-in functions. Arguments are
// already checked; these functions pick the overload, convert abstract
// arguments, and set `call.ty`.
import type { Diagnostic } from "./diagnostic.ts";
import type { CallExpr, Expr } from "./ast.ts";
import {
  concretizeDefault,
  convertExpr,
  convertValue,
  defaultScalar,
  pushError,
  sameShape,
  unifyScalar,
} from "./coerce.ts";
import {
  arrayType,
  TY_BOOL,
  TY_F32,
  TY_I32,
  TY_U32,
  isAbstractScalar,
  isAbstractType,
  isFloatScalar,
  isIntScalar,
  matrixType,
  scalarKindOf,
  scalarType,
  typeEquals,
  typeToString,
  vectorType,
  withScalar,
} from "./types.ts";
import type { ScalarKind, StructType, Type } from "./types.ts";

function berr(diags: Diagnostic[], e: { pos: { line: number; col: number } }, message: string): void {
  pushError(diags, e.pos.line, e.pos.col, message);
}

// ---- constructors -------------------------------------------------------------

export interface CtorTarget {
  kind: "scalar" | "vector" | "matrix" | "array" | "struct";
  // Element scalar kind; "" when the template was omitted and must be inferred.
  scalar: ScalarKind | "";
  size: number;
  cols: number;
  rows: number;
  elem: Type | null;
  count: number;
  struct: StructType | null;
}

function numericOrBool(t: Type): boolean {
  return t.kind === "scalar" || t.kind === "vector";
}

// The element kind inferred from constructor arguments, or "" on conflict.
function inferElementScalar(diags: Diagnostic[], call: CallExpr): ScalarKind | "" {
  let concrete: ScalarKind | "" = "";
  let anyFloat = false;
  for (let i = 0; i < call.args.length; i++) {
    const s = scalarKindOf(call.args[i]!.ty!);
    if (s === "") {
      berr(diags, call.args[i]!, "cannot use '" + typeToString(call.args[i]!.ty!) + "' as a component");
      return "";
    }
    if (isAbstractScalar(s)) {
      if (s === "af") anyFloat = true;
      continue;
    }
    if (concrete !== "" && concrete !== s) {
      berr(diags, call.args[i]!, "components have different types ('" + concrete + "' and '" + s + "')");
      return "";
    }
    concrete = s;
  }
  if (concrete !== "") return concrete;
  return anyFloat ? "af" : "ai";
}

export function checkConstructor(diags: Diagnostic[], call: CallExpr, target: CtorTarget): void {
  const args = call.args;
  if (target.kind === "scalar") {
    call.callKind = "convert";
    const to = target.scalar as ScalarKind;
    call.ty = scalarType(to);
    if (args.length === 0) {
      call.constValue = 0;
      return;
    }
    if (args.length > 1) {
      berr(diags, call, "'" + to + "' conversion takes at most one argument");
      return;
    }
    const a = args[0]!;
    if (a.ty!.kind !== "scalar") {
      berr(diags, a, "cannot convert '" + typeToString(a.ty!) + "' to '" + to + "'");
      return;
    }
    const from = a.ty!.scalar;
    if (a.constValue !== undefined) {
      const v = convertValue(a.constValue, from, to);
      if (v === null) {
        berr(diags, a, "value " + String(a.constValue) + " cannot be represented as '" + to + "'");
        return;
      }
      call.constValue = v;
      return;
    }
    concretizeDefault(diags, a);
    return;
  }

  if (target.kind === "vector") {
    call.callKind = "vector";
    const n = target.size;
    if (args.length === 0) {
      if (target.scalar === "") {
        berr(diags, call, "cannot infer the element type of 'vec" + n + "()'");
        return;
      }
      call.ty = vectorType(n, target.scalar);
      return;
    }
    for (let i = 0; i < args.length; i++) {
      if (!numericOrBool(args[i]!.ty!)) {
        berr(diags, args[i]!, "cannot use '" + typeToString(args[i]!.ty!) + "' to build a vector");
        return;
      }
    }
    const elem = target.scalar !== "" ? target.scalar : inferElementScalar(diags, call);
    if (elem === "") return;
    call.ty = vectorType(n, elem);
    if (args.length === 1) {
      const a = args[0]!;
      if (a.ty!.kind === "scalar") {
        if (!convertExpr(diags, a, scalarType(elem))) {
          berr(diags, a, "expected '" + elem + "' but found '" + typeToString(a.ty!) + "'");
        }
        return;
      }
      if (a.ty!.kind === "vector" && a.ty!.size === n) {
        // Value conversion between vector element types.
        if (isAbstractType(a.ty!)) convertExpr(diags, a, vectorType(n, elem));
        return;
      }
      berr(diags, a, "cannot build 'vec" + n + "' from '" + typeToString(a.ty!) + "'");
      return;
    }
    let total = 0;
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!;
      const comps = a.ty!.kind === "vector" ? a.ty!.size : 1;
      total += comps;
      const want = a.ty!.kind === "vector" ? vectorType(comps, elem) : scalarType(elem);
      if (!convertExpr(diags, a, want)) {
        berr(diags, a, "expected '" + typeToString(want) + "' but found '" + typeToString(a.ty!) + "'");
        return;
      }
    }
    if (total !== n) berr(diags, call, "'vec" + n + "' constructor has " + total + " components, expected " + n);
    return;
  }

  if (target.kind === "matrix") {
    call.callKind = "matrix";
    const cols = target.cols;
    const rows = target.rows;
    if (args.length === 0) {
      if (target.scalar === "") {
        berr(diags, call, "cannot infer the element type of 'mat" + cols + "x" + rows + "()'");
        return;
      }
      call.ty = matrixType(cols, rows, target.scalar);
      return;
    }
    const elem = target.scalar !== "" ? target.scalar : inferElementScalar(diags, call);
    if (elem === "") return;
    if (!isFloatScalar(elem) && elem !== "ai") {
      berr(diags, call, "matrix elements must be floating point");
      return;
    }
    const matElem: ScalarKind = elem === "ai" ? "af" : elem;
    call.ty = matrixType(cols, rows, matElem);
    const allScalars = args.length === cols * rows;
    const allColumns = args.length === cols;
    if (!allScalars && !allColumns) {
      berr(diags, call, "'mat" + cols + "x" + rows + "' constructor takes " + cols * rows + " scalars or " + cols + " column vectors");
      return;
    }
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!;
      const want = allScalars && args.length !== cols ? scalarType(matElem) : vectorType(rows, matElem);
      if (allScalars && allColumns && a.ty!.kind === "vector") {
        if (!convertExpr(diags, a, vectorType(rows, matElem))) berr(diags, a, "expected a column vector");
        continue;
      }
      if (!convertExpr(diags, a, want)) {
        berr(diags, a, "expected '" + typeToString(want) + "' but found '" + typeToString(a.ty!) + "'");
        return;
      }
    }
    return;
  }

  if (target.kind === "array") {
    call.callKind = "array";
    if (args.length === 0) {
      if (target.elem === null || target.count <= 0) {
        berr(diags, call, "cannot infer the type of 'array()'");
        return;
      }
      call.ty = arrayType(target.elem, target.count);
      return;
    }
    let elem: Type | null = target.elem;
    if (elem === null) {
      for (let i = 0; i < args.length; i++) {
        const t = args[i]!.ty!;
        if (!isAbstractType(t)) {
          elem = t;
          break;
        }
      }
      if (elem === null) {
        // All abstract: shape of the first, widest scalar kind.
        const first = args[0]!.ty!;
        let s = scalarKindOf(first);
        for (let i = 1; i < args.length; i++) {
          const o = scalarKindOf(args[i]!.ty!);
          if (s !== "" && o !== "") {
            const u = unifyScalar(s, o);
            if (u === "") {
              berr(diags, args[i]!, "array elements have different types");
              return;
            }
            s = u;
          }
        }
        elem = s === "" ? first : withScalar(first, s);
      }
    }
    for (let i = 0; i < args.length; i++) {
      if (!convertExpr(diags, args[i]!, elem) && !typeEquals(args[i]!.ty!, elem)) {
        berr(diags, args[i]!, "expected '" + typeToString(elem) + "' but found '" + typeToString(args[i]!.ty!) + "'");
        return;
      }
    }
    if (target.count > 0 && target.count !== args.length) {
      berr(diags, call, "array has " + args.length + " elements, expected " + target.count);
      return;
    }
    call.ty = arrayType(elem, args.length);
    return;
  }

  // struct
  call.callKind = "struct";
  const st = target.struct!;
  call.ty = st;
  if (args.length === 0) return;
  if (args.length !== st.members.length) {
    berr(diags, call, "'" + st.name + "' has " + st.members.length + " members but " + args.length + " arguments were given");
    return;
  }
  for (let i = 0; i < args.length; i++) {
    const want = st.members[i]!.ty;
    if (!convertExpr(diags, args[i]!, want) && !typeEquals(args[i]!.ty!, want)) {
      berr(diags, args[i]!, "member '" + st.members[i]!.name + "' expects '" + typeToString(want) + "' but found '" + typeToString(args[i]!.ty!) + "'");
      return;
    }
  }
}

// ---- built-in functions ----------------------------------------------------------

type GenClass = "float" | "numeric" | "signed" | "int";

function classAccepts(cls: GenClass, s: ScalarKind): boolean {
  if (cls === "float") return s === "f32" || s === "f16";
  if (cls === "numeric") return s === "i32" || s === "u32" || s === "f32" || s === "f16";
  if (cls === "signed") return s === "i32" || s === "f32" || s === "f16";
  return s === "i32" || s === "u32";
}

// Finds the common scalar/vector type of the arguments at `idx`, converting
// abstract arguments. Returns null (after reporting) when there is none.
function genType(diags: Diagnostic[], call: CallExpr, idx: number[], cls: GenClass): Type | null {
  let concrete: Type | null = null;
  for (let k = 0; k < idx.length; k++) {
    const a = call.args[idx[k]!]!;
    const t = a.ty!;
    if (t.kind !== "scalar" && t.kind !== "vector") {
      berr(diags, a, "'" + call.name + "' does not accept '" + typeToString(t) + "'");
      return null;
    }
    if (!isAbstractType(t)) {
      if (concrete !== null && !typeEquals(concrete, t)) {
        berr(diags, a, "'" + call.name + "' arguments must have the same type, found '" + typeToString(concrete) + "' and '" + typeToString(t) + "'");
        return null;
      }
      concrete = t;
    }
  }
  let result: Type;
  if (concrete !== null) {
    result = concrete;
  } else {
    const first = call.args[idx[0]!]!.ty!;
    let anyFloat = false;
    for (let k = 0; k < idx.length; k++) {
      const t = call.args[idx[k]!]!.ty!;
      if (!sameShape(first, t)) {
        berr(diags, call.args[idx[k]!]!, "'" + call.name + "' arguments must have the same shape");
        return null;
      }
      if (scalarKindOf(t) === "af") anyFloat = true;
    }
    const s: ScalarKind = cls === "float" || anyFloat ? "f32" : "i32";
    result = withScalar(first, s);
  }
  const rs = scalarKindOf(result) as ScalarKind;
  if (!classAccepts(cls, rs)) {
    berr(diags, call, "'" + call.name + "' does not accept '" + typeToString(result) + "'");
    return null;
  }
  for (let k = 0; k < idx.length; k++) {
    const a = call.args[idx[k]!]!;
    if (!convertExpr(diags, a, result)) {
      berr(diags, a, "'" + call.name + "' expects '" + typeToString(result) + "' but found '" + typeToString(a.ty!) + "'");
      return null;
    }
  }
  return result;
}

function arity(diags: Diagnostic[], call: CallExpr, n: number): boolean {
  if (call.args.length === n) return true;
  berr(diags, call, "'" + call.name + "' takes " + n + " argument" + (n === 1 ? "" : "s") + " but " + call.args.length + " were given");
  return false;
}

const FLOAT_UNARY = [
  "ceil", "floor", "round", "fract", "sqrt", "inverseSqrt", "sin", "cos", "tan", "asin", "acos", "atan",
  "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "exp", "exp2", "log", "log2", "trunc", "saturate",
  "radians", "degrees",
];
const DERIVATIVES = [
  "fwidth", "fwidthCoarse", "fwidthFine", "dpdx", "dpdxCoarse", "dpdxFine", "dpdy", "dpdyCoarse", "dpdyFine",
];
const FLOAT_BINARY = ["pow", "atan2", "step", "reflect"];

export const BUILTIN_NONE = "";
export const BUILTIN_OK = "ok";
export const BUILTIN_FRAGMENT_ONLY = "fragment-only";

export function isBuiltinName(name: string): boolean {
  return (
    FLOAT_UNARY.indexOf(name) >= 0 ||
    DERIVATIVES.indexOf(name) >= 0 ||
    FLOAT_BINARY.indexOf(name) >= 0 ||
    [
      "abs", "sign", "min", "max", "clamp", "mix", "smoothstep", "fma", "length", "distance", "normalize", "dot",
      "cross", "select", "all", "any", "transpose", "textureSample", "textureSampleLevel", "textureLoad",
      "textureDimensions", "textureNumLevels",
    ].indexOf(name) >= 0
  );
}

// Returns BUILTIN_NONE when `call.name` is not a built-in function; otherwise
// types the call (reporting errors) and says whether it is fragment-only.
export function checkBuiltin(diags: Diagnostic[], call: CallExpr): string {
  const name = call.name;
  const args = call.args;
  if (!isBuiltinName(name)) return BUILTIN_NONE;
  call.callKind = "builtin";
  call.ty = TY_F32;

  if (FLOAT_UNARY.indexOf(name) >= 0 || DERIVATIVES.indexOf(name) >= 0) {
    if (!arity(diags, call, 1)) return BUILTIN_OK;
    const t = genType(diags, call, [0], "float");
    if (t !== null) call.ty = t;
    return DERIVATIVES.indexOf(name) >= 0 ? BUILTIN_FRAGMENT_ONLY : BUILTIN_OK;
  }
  if (FLOAT_BINARY.indexOf(name) >= 0) {
    if (!arity(diags, call, 2)) return BUILTIN_OK;
    const t = genType(diags, call, [0, 1], "float");
    if (t !== null) call.ty = t;
    return BUILTIN_OK;
  }

  switch (name) {
    case "abs":
    case "sign": {
      if (!arity(diags, call, 1)) return BUILTIN_OK;
      const t = genType(diags, call, [0], name === "abs" ? "numeric" : "signed");
      if (t !== null) call.ty = t;
      return BUILTIN_OK;
    }
    case "min":
    case "max": {
      if (!arity(diags, call, 2)) return BUILTIN_OK;
      const t = genType(diags, call, [0, 1], "numeric");
      if (t !== null) call.ty = t;
      return BUILTIN_OK;
    }
    case "clamp": {
      if (!arity(diags, call, 3)) return BUILTIN_OK;
      const t = genType(diags, call, [0, 1, 2], "numeric");
      if (t !== null) call.ty = t;
      return BUILTIN_OK;
    }
    case "smoothstep":
    case "fma": {
      if (!arity(diags, call, 3)) return BUILTIN_OK;
      const t = genType(diags, call, [0, 1, 2], "float");
      if (t !== null) call.ty = t;
      return BUILTIN_OK;
    }
    case "mix": {
      if (!arity(diags, call, 3)) return BUILTIN_OK;
      const third = args[2]!.ty!;
      const first = args[0]!.ty!;
      if (first.kind === "vector" && third.kind === "scalar") {
        const t = genType(diags, call, [0, 1], "float");
        if (t === null) return BUILTIN_OK;
        const elem = scalarType(scalarKindOf(t) as ScalarKind);
        if (!convertExpr(diags, args[2]!, elem)) {
          berr(diags, args[2]!, "'mix' weight must be '" + typeToString(elem) + "'");
          return BUILTIN_OK;
        }
        call.ty = t;
        return BUILTIN_OK;
      }
      const t = genType(diags, call, [0, 1, 2], "float");
      if (t !== null) call.ty = t;
      return BUILTIN_OK;
    }
    case "length": {
      if (!arity(diags, call, 1)) return BUILTIN_OK;
      const t = genType(diags, call, [0], "float");
      if (t !== null) call.ty = scalarType(scalarKindOf(t) as ScalarKind);
      return BUILTIN_OK;
    }
    case "distance": {
      if (!arity(diags, call, 2)) return BUILTIN_OK;
      const t = genType(diags, call, [0, 1], "float");
      if (t !== null) call.ty = scalarType(scalarKindOf(t) as ScalarKind);
      return BUILTIN_OK;
    }
    case "normalize": {
      if (!arity(diags, call, 1)) return BUILTIN_OK;
      const t = genType(diags, call, [0], "float");
      if (t !== null) {
        if (t.kind !== "vector") berr(diags, args[0]!, "'normalize' requires a vector");
        call.ty = t;
      }
      return BUILTIN_OK;
    }
    case "dot": {
      if (!arity(diags, call, 2)) return BUILTIN_OK;
      const t = genType(diags, call, [0, 1], "numeric");
      if (t !== null) {
        if (t.kind !== "vector") berr(diags, args[0]!, "'dot' requires vectors");
        else call.ty = scalarType(t.scalar);
      }
      return BUILTIN_OK;
    }
    case "cross": {
      if (!arity(diags, call, 2)) return BUILTIN_OK;
      const t = genType(diags, call, [0, 1], "float");
      if (t !== null) {
        if (t.kind !== "vector" || t.size !== 3) berr(diags, args[0]!, "'cross' requires vec3 arguments");
        call.ty = t;
      }
      return BUILTIN_OK;
    }
    case "select": {
      if (!arity(diags, call, 3)) return BUILTIN_OK;
      const cond = args[2]!;
      if (!((cond.ty!.kind === "scalar" || cond.ty!.kind === "vector") && cond.ty!.scalar === "bool")) {
        berr(diags, cond, "'select' condition must be bool");
        return BUILTIN_OK;
      }
      const a0 = args[0]!.ty!;
      const a1 = args[1]!.ty!;
      const boolOperands =
        ((a0.kind === "scalar" || a0.kind === "vector") && a0.scalar === "bool") ||
        ((a1.kind === "scalar" || a1.kind === "vector") && a1.scalar === "bool");
      let t: Type | null;
      if (boolOperands) {
        if (!typeEquals(a0, a1)) {
          berr(diags, args[1]!, "'select' operands must have the same type");
          return BUILTIN_OK;
        }
        t = a0;
      } else {
        t = genType(diags, call, [0, 1], "numeric");
      }
      if (t === null) return BUILTIN_OK;
      if (cond.ty!.kind === "vector" && (t.kind !== "vector" || t.size !== cond.ty!.size)) {
        berr(diags, cond, "'select' vector condition must match the operand size");
        return BUILTIN_OK;
      }
      call.ty = t;
      return BUILTIN_OK;
    }
    case "all":
    case "any": {
      if (!arity(diags, call, 1)) return BUILTIN_OK;
      const t = args[0]!.ty!;
      call.ty = TY_BOOL;
      if (!((t.kind === "scalar" || t.kind === "vector") && t.scalar === "bool")) {
        berr(diags, args[0]!, "'" + name + "' requires a bool or bool vector");
      }
      return BUILTIN_OK;
    }
    case "transpose": {
      if (!arity(diags, call, 1)) return BUILTIN_OK;
      const t = args[0]!.ty!;
      if (t.kind !== "matrix") {
        berr(diags, args[0]!, "'transpose' requires a matrix");
        return BUILTIN_OK;
      }
      call.ty = matrixType(t.rows, t.cols, t.scalar);
      return BUILTIN_OK;
    }
    default:
      break;
  }

  return checkTextureBuiltin(diags, call);
}

function coordType(dim: string): Type {
  if (dim === "1d") return TY_F32;
  if (dim === "2d" || dim === "2d_array") return vectorType(2, "f32");
  return vectorType(3, "f32");
}

function intCoordType(dim: string, like: Type | null): Type {
  const s: ScalarKind = like !== null && scalarKindOf(like) === "u32" ? "u32" : "i32";
  if (dim === "1d") return scalarType(s);
  if (dim === "2d" || dim === "2d_array") return vectorType(2, s);
  return vectorType(3, s);
}

function isArrayDim(dim: string): boolean {
  return dim === "2d_array" || dim === "cube_array";
}

// An index argument: i32 or u32 (abstract int becomes i32).
function checkIndexArg(diags: Diagnostic[], a: Expr, what: string): boolean {
  if (isAbstractType(a.ty!)) {
    if (!convertExpr(diags, a, TY_I32)) {
      berr(diags, a, what + " must be an integer");
      return false;
    }
    return true;
  }
  if (a.ty!.kind === "scalar" && (a.ty!.scalar === "i32" || a.ty!.scalar === "u32")) return true;
  berr(diags, a, what + " must be i32 or u32, found '" + typeToString(a.ty!) + "'");
  return false;
}

function checkTextureBuiltin(diags: Diagnostic[], call: CallExpr): string {
  const name = call.name;
  const args = call.args;
  if (args.length === 0) {
    berr(diags, call, "'" + name + "' needs a texture argument");
    return BUILTIN_OK;
  }
  const tex = args[0]!.ty!;
  if (tex.kind !== "texture") {
    berr(diags, args[0]!, "'" + name + "' expects a texture, found '" + typeToString(tex) + "'");
    return BUILTIN_OK;
  }

  if (name === "textureDimensions" || name === "textureNumLevels") {
    if (name === "textureNumLevels") {
      if (!arity(diags, call, 1)) return BUILTIN_OK;
      call.ty = TY_U32;
      return BUILTIN_OK;
    }
    if (args.length < 1 || args.length > 2) {
      berr(diags, call, "'textureDimensions' takes 1 or 2 arguments");
      return BUILTIN_OK;
    }
    if (args.length === 2) checkIndexArg(diags, args[1]!, "mip level");
    const d = tex.dim;
    call.ty = d === "1d" ? TY_U32 : d === "3d" ? vectorType(3, "u32") : vectorType(2, "u32");
    return BUILTIN_OK;
  }

  const sampling = name === "textureSample" || name === "textureSampleLevel";
  let next = 1;
  if (sampling) {
    if (args.length < 3) {
      berr(diags, call, "'" + name + "' needs a texture, a sampler and coordinates");
      return BUILTIN_OK;
    }
    const s = args[1]!.ty!;
    if (s.kind !== "sampler" || s.comparison) {
      berr(diags, args[1]!, "'" + name + "' expects a non-comparison sampler");
      return BUILTIN_OK;
    }
    if (tex.storageFormat !== "" || tex.multisampled) {
      berr(diags, args[0]!, "'" + name + "' cannot sample '" + typeToString(tex) + "'");
      return BUILTIN_OK;
    }
    next = 2;
  }
  if (args.length <= next) {
    berr(diags, call, "'" + name + "' needs coordinates");
    return BUILTIN_OK;
  }
  const coords = args[next]!;
  if (sampling) {
    const want = coordType(tex.dim);
    if (!convertExpr(diags, coords, want)) {
      berr(diags, coords, "'" + name + "' coordinates must be '" + typeToString(want) + "', found '" + typeToString(coords.ty!) + "'");
      return BUILTIN_OK;
    }
  } else {
    const want = intCoordType(tex.dim, coords.ty!);
    if (!convertExpr(diags, coords, want) && !typeEquals(coords.ty!, want)) {
      berr(diags, coords, "'textureLoad' coordinates must be integers, found '" + typeToString(coords.ty!) + "'");
      return BUILTIN_OK;
    }
  }
  next++;
  if (isArrayDim(tex.dim)) {
    if (args.length <= next) {
      berr(diags, call, "'" + name + "' needs an array index");
      return BUILTIN_OK;
    }
    if (!checkIndexArg(diags, args[next]!, "array index")) return BUILTIN_OK;
    next++;
  }
  if (name === "textureSampleLevel") {
    if (args.length <= next) {
      berr(diags, call, "'textureSampleLevel' needs a level");
      return BUILTIN_OK;
    }
    if (!convertExpr(diags, args[next]!, TY_F32)) {
      berr(diags, args[next]!, "'textureSampleLevel' level must be f32");
      return BUILTIN_OK;
    }
    next++;
  } else if (name === "textureLoad") {
    if (args.length <= next) {
      berr(diags, call, "'textureLoad' needs a level or sample index");
      return BUILTIN_OK;
    }
    if (!checkIndexArg(diags, args[next]!, "level")) return BUILTIN_OK;
    next++;
  }
  if (args.length !== next) {
    berr(diags, call, "'" + name + "' takes " + next + " arguments but " + args.length + " were given (offsets are not supported yet)");
    return BUILTIN_OK;
  }
  if (tex.depth) call.ty = TY_F32;
  else call.ty = vectorType(4, tex.sampled);
  return name === "textureSample" ? BUILTIN_FRAGMENT_ONLY : BUILTIN_OK;
}

export { defaultScalar, isIntScalar };
