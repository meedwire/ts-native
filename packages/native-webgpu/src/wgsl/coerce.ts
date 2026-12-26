// Abstract-numeric conversion and constant folding.
//
// AbstractInt / AbstractFloat literals have no fixed type until a context asks
// for one. Scalar abstract expressions are folded to a number (`constValue`)
// and the writers print that number in whatever concrete type the context
// picked. Non-scalar abstract expressions (vec2(0.0), ...) are retyped
// recursively.
import type { Diagnostic } from "./diagnostic.ts";
import type { Expr } from "./ast.ts";
import { f32round } from "./f32.ts";
import {
  arrayType,
  isAbstractType,
  scalarKindOf,
  scalarType,
  typeEquals,
  typeToString,
  withScalar,
} from "./types.ts";
import type { ScalarKind, Type } from "./types.ts";

export function pushError(diags: Diagnostic[], line: number, col: number, message: string): void {
  diags.push({ severity: "error", message, line, col });
}

// Implicit conversion rank between scalar kinds (the spec's "automatic conversions").
export function scalarFits(from: ScalarKind, to: ScalarKind): boolean {
  if (from === to) return true;
  if (from === "ai") return to === "af" || to === "i32" || to === "u32" || to === "f32" || to === "f16";
  if (from === "af") return to === "f32" || to === "f16";
  return false;
}

export function defaultScalar(s: ScalarKind): ScalarKind {
  if (s === "ai") return "i32";
  if (s === "af") return "f32";
  return s;
}

export function defaultType(t: Type): Type {
  if (!isAbstractType(t)) return t;
  if (t.kind === "array") return arrayType(defaultType(t.elem), t.count);
  const s = scalarKindOf(t);
  return s === "" ? t : withScalar(t, defaultScalar(s));
}

const I32_MIN = -2147483648;
const I32_MAX = 2147483647;
const U32_MAX = 4294967295;
const F32_MAX = 3.4028234663852886e38;

// Converts a folded value between scalar kinds. Returns null when the value is
// not representable (the caller reports it).
export function convertValue(value: number, from: ScalarKind, to: ScalarKind): number | null {
  if (to === "bool") return value !== 0 ? 1 : 0;
  if (to === "i32") {
    const v = isFloatKind(from) ? Math.trunc(value) : value;
    return v >= I32_MIN && v <= I32_MAX ? v : null;
  }
  if (to === "u32") {
    const v = isFloatKind(from) ? Math.trunc(value) : value;
    return v >= 0 && v <= U32_MAX ? v : null;
  }
  if (to === "f32") {
    if (!isFinite(value) || Math.abs(value) > F32_MAX) return null;
    return f32round(value);
  }
  if (to === "ai") return Math.abs(value) <= 9223372036854775807 ? value : null;
  if (to === "af") return isFinite(value) ? value : null;
  return null;
}

function isFloatKind(s: ScalarKind): boolean {
  return s === "f32" || s === "f16" || s === "af";
}

// ---- conversion of expressions ----------------------------------------------

export function sameShape(a: Type, b: Type): boolean {
  if (a.kind === "scalar" && b.kind === "scalar") return true;
  if (a.kind === "vector" && b.kind === "vector") return a.size === b.size;
  if (a.kind === "matrix" && b.kind === "matrix") return a.cols === b.cols && a.rows === b.rows;
  if (a.kind === "array" && b.kind === "array") return a.count === b.count && sameShape(a.elem, b.elem);
  return false;
}

// Makes `e` have type `target` when it is an abstract expression that converts
// implicitly (or already has that type). Returns false when it cannot.
export function convertExpr(diags: Diagnostic[], e: Expr, target: Type): boolean {
  const from = e.ty!;
  if (typeEquals(from, target)) return true;
  if (!isAbstractType(from)) return false;
  if (!sameShape(from, target)) return false;
  const fs = scalarKindOf(from);
  const ts = scalarKindOf(target);
  if (fs === "" || ts === "") return false;
  if (!scalarFits(fs, ts)) return false;
  return retype(diags, e, target);
}

export function concretizeDefault(diags: Diagnostic[], e: Expr): boolean {
  if (!isAbstractType(e.ty!)) return true;
  return convertExpr(diags, e, defaultType(e.ty!));
}

function retype(diags: Diagnostic[], e: Expr, target: Type): boolean {
  const ts = scalarKindOf(target);
  const fromScalar = scalarKindOf(e.ty!);
  if (e.constValue !== undefined && target.kind === "scalar" && fromScalar !== "") {
    const v = convertValue(e.constValue, fromScalar, ts as ScalarKind);
    if (v === null) {
      pushError(diags, e.pos.line, e.pos.col, "value " + String(e.constValue) + " cannot be represented as '" + typeToString(target) + "'");
      return false;
    }
    e.constValue = v;
    e.ty = target;
    return true;
  }
  e.ty = target;
  if (ts === "") return true;
  let ok = true;
  if (e.kind === "Unary") {
    ok = retypeChild(diags, e.operand, ts as ScalarKind);
  } else if (e.kind === "Binary") {
    ok = retypeChild(diags, e.left, ts as ScalarKind) && retypeChild(diags, e.right, ts as ScalarKind);
  } else if (e.kind === "Call") {
    for (let i = 0; i < e.args.length && ok; i++) ok = retypeChild(diags, e.args[i]!, ts as ScalarKind);
  } else if (e.kind === "Member") {
    ok = retypeChild(diags, e.object, ts as ScalarKind);
  } else if (e.kind === "Index") {
    ok = retypeChild(diags, e.object, ts as ScalarKind);
  }
  return ok;
}

function retypeChild(diags: Diagnostic[], child: Expr, ts: ScalarKind): boolean {
  if (!isAbstractType(child.ty!)) return true;
  return retype(diags, child, withScalar(child.ty!, ts));
}

// The scalar kind two operands share, converting abstract operands as needed.
// Returns "" when they do not unify.
export function unifyScalar(a: ScalarKind, b: ScalarKind): ScalarKind | "" {
  if (a === b) return a;
  const aAbs = a === "ai" || a === "af";
  const bAbs = b === "ai" || b === "af";
  if (aAbs && bAbs) return "af";
  if (aAbs) return scalarFits(a, b) ? b : "";
  if (bAbs) return scalarFits(b, a) ? a : "";
  return "";
}

// ---- constant folding ----------------------------------------------------------

export interface Folded {
  value: number;
  error: string;
}

function ok(value: number): Folded {
  return { value, error: "" };
}

function bad(error: string): Folded {
  return { value: 0, error };
}

function inRange(v: number, s: ScalarKind): boolean {
  if (s === "i32") return v >= I32_MIN && v <= I32_MAX;
  if (s === "u32") return v >= 0 && v <= U32_MAX;
  if (s === "ai") return Math.abs(v) <= 9223372036854775807;
  return true;
}

function finishFloat(v: number, s: ScalarKind): Folded {
  if (s === "f32") {
    const r = f32round(v);
    if (!isFinite(r)) return bad("overflow in constant expression");
    return ok(r);
  }
  if (!isFinite(v)) return bad("overflow in constant expression");
  return ok(v);
}

export function foldUnary(op: string, v: number, s: ScalarKind): Folded {
  if (op === "-") {
    if (s === "u32" || s === "bool") return bad("cannot negate '" + s + "'");
    if (s === "i32" || s === "ai") return inRange(-v, s) ? ok(-v) : bad("overflow in constant expression");
    return ok(-v);
  }
  if (op === "!") return ok(v === 0 ? 1 : 0);
  if (op === "~") {
    if (s === "u32") return ok((~v) >>> 0);
    return ok(-v - 1);
  }
  return bad("unsupported constant operator '" + op + "'");
}

export function foldBinary(op: string, a: number, b: number, s: ScalarKind): Folded {
  const isFloat = s === "f32" || s === "f16" || s === "af";
  switch (op) {
    case "+":
    case "-":
    case "*": {
      const r = op === "+" ? a + b : op === "-" ? a - b : a * b;
      if (isFloat) return finishFloat(r, s);
      return inRange(r, s) ? ok(r) : bad("overflow in constant expression");
    }
    case "/": {
      if (isFloat) {
        if (b === 0) return bad("division by zero in constant expression");
        return finishFloat(a / b, s);
      }
      if (b === 0) return bad("division by zero in constant expression");
      const r = Math.trunc(a / b);
      return inRange(r, s) ? ok(r) : bad("overflow in constant expression");
    }
    case "%": {
      if (b === 0) return bad("remainder by zero in constant expression");
      if (isFloat) return finishFloat(a % b, s);
      return ok(a % b);
    }
    case "&":
    case "|":
    case "^": {
      if (s === "ai" && (a < -2147483648 || a > 2147483647 || b < -2147483648 || b > 2147483647)) {
        return bad("abstract-int bitwise operations beyond 32 bits are not supported yet");
      }
      const r = op === "&" ? a & b : op === "|" ? a | b : a ^ b;
      return ok(s === "u32" ? r >>> 0 : r);
    }
    case "<<":
    case ">>": {
      if (b < 0 || b >= 32) return bad("shift amount out of range in constant expression");
      if (s === "u32") return ok(op === "<<" ? (a << b) >>> 0 : a >>> b);
      if (s === "i32") return ok(op === "<<" ? a << b : a >> b);
      return ok(op === "<<" ? a * Math.pow(2, b) : Math.floor(a / Math.pow(2, b)));
    }
    case "==": return ok(a === b ? 1 : 0);
    case "!=": return ok(a !== b ? 1 : 0);
    case "<": return ok(a < b ? 1 : 0);
    case ">": return ok(a > b ? 1 : 0);
    case "<=": return ok(a <= b ? 1 : 0);
    case ">=": return ok(a >= b ? 1 : 0);
    case "&&": return ok(a !== 0 && b !== 0 ? 1 : 0);
    case "||": return ok(a !== 0 || b !== 0 ? 1 : 0);
    default: return bad("unsupported constant operator '" + op + "'");
  }
}

export { scalarType };
