// WGSL type model shared by the checker and the writers.

export type ScalarKind = "bool" | "i32" | "u32" | "f32" | "f16" | "ai" | "af";

export interface ScalarType {
  kind: "scalar";
  scalar: ScalarKind;
}
export interface VectorType {
  kind: "vector";
  size: number;
  scalar: ScalarKind;
}
export interface MatrixType {
  kind: "matrix";
  cols: number;
  rows: number;
  scalar: ScalarKind;
}
export interface ArrayType {
  kind: "array";
  elem: Type;
  // 0 means runtime-sized.
  count: number;
}
export interface StructMemberInfo {
  name: string;
  ty: Type;
  offset: number;
  size: number;
  align: number;
  location: number;
  builtin: string;
  interpolation: string;
  sampling: string;
}
export interface StructType {
  kind: "struct";
  name: string;
  members: StructMemberInfo[];
  size: number;
  align: number;
}
export interface TextureType {
  kind: "texture";
  dim: string;
  sampled: ScalarKind;
  depth: boolean;
  multisampled: boolean;
  storageFormat: string;
  access: string;
}
export interface SamplerType {
  kind: "sampler";
  comparison: boolean;
}
export interface VoidType {
  kind: "void";
}

export type Type =
  | ScalarType
  | VectorType
  | MatrixType
  | ArrayType
  | StructType
  | TextureType
  | SamplerType
  | VoidType;

export function scalarType(scalar: ScalarKind): ScalarType {
  return { kind: "scalar", scalar };
}
export function vectorType(size: number, scalar: ScalarKind): VectorType {
  return { kind: "vector", size, scalar };
}
export function matrixType(cols: number, rows: number, scalar: ScalarKind): MatrixType {
  return { kind: "matrix", cols, rows, scalar };
}

export const TY_VOID: VoidType = { kind: "void" };
export const TY_BOOL = scalarType("bool");
export const TY_I32 = scalarType("i32");
export const TY_U32 = scalarType("u32");
export const TY_F32 = scalarType("f32");
export const TY_F16 = scalarType("f16");
export const TY_AI = scalarType("ai");
export const TY_AF = scalarType("af");

export function isAbstractScalar(s: ScalarKind): boolean {
  return s === "ai" || s === "af";
}
export function isFloatScalar(s: ScalarKind): boolean {
  return s === "f32" || s === "f16" || s === "af";
}
export function isIntScalar(s: ScalarKind): boolean {
  return s === "i32" || s === "u32" || s === "ai";
}

// The scalar kind a numeric type is built from, or "" when there is none.
export function scalarKindOf(t: Type): ScalarKind | "" {
  if (t.kind === "scalar" || t.kind === "vector" || t.kind === "matrix") return t.scalar;
  return "";
}

export function isAbstractType(t: Type): boolean {
  if (t.kind === "scalar" || t.kind === "vector" || t.kind === "matrix") return isAbstractScalar(t.scalar);
  if (t.kind === "array") return isAbstractType(t.elem);
  return false;
}

// The same shape with another scalar kind (scalar, vector or matrix only).
export function withScalar(t: Type, scalar: ScalarKind): Type {
  if (t.kind === "scalar") return scalarType(scalar);
  if (t.kind === "vector") return vectorType(t.size, scalar);
  if (t.kind === "matrix") return matrixType(t.cols, t.rows, scalar);
  if (t.kind === "array") return arrayType(withScalar(t.elem, scalar), t.count);
  return t;
}

export function typeEquals(a: Type, b: Type): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "scalar" && b.kind === "scalar") return a.scalar === b.scalar;
  if (a.kind === "vector" && b.kind === "vector") return a.size === b.size && a.scalar === b.scalar;
  if (a.kind === "matrix" && b.kind === "matrix") {
    return a.cols === b.cols && a.rows === b.rows && a.scalar === b.scalar;
  }
  if (a.kind === "array" && b.kind === "array") return a.count === b.count && typeEquals(a.elem, b.elem);
  if (a.kind === "struct" && b.kind === "struct") return a === b || a.name === b.name;
  if (a.kind === "texture" && b.kind === "texture") {
    return (
      a.dim === b.dim &&
      a.sampled === b.sampled &&
      a.depth === b.depth &&
      a.multisampled === b.multisampled &&
      a.storageFormat === b.storageFormat &&
      a.access === b.access
    );
  }
  if (a.kind === "sampler" && b.kind === "sampler") return a.comparison === b.comparison;
  return a.kind === "void" && b.kind === "void";
}

function scalarName(s: ScalarKind): string {
  if (s === "ai") return "abstract-int";
  if (s === "af") return "abstract-float";
  return s;
}

export function typeToString(t: Type): string {
  if (t.kind === "scalar") return scalarName(t.scalar);
  if (t.kind === "vector") return "vec" + t.size + "<" + scalarName(t.scalar) + ">";
  if (t.kind === "matrix") return "mat" + t.cols + "x" + t.rows + "<" + scalarName(t.scalar) + ">";
  if (t.kind === "array") {
    return t.count === 0 ? "array<" + typeToString(t.elem) + ">" : "array<" + typeToString(t.elem) + ", " + t.count + ">";
  }
  if (t.kind === "struct") return t.name;
  if (t.kind === "texture") {
    if (t.depth) return "texture_depth_" + t.dim;
    if (t.storageFormat !== "") return "texture_storage_" + t.dim + "<" + t.storageFormat + ", " + t.access + ">";
    return (t.multisampled ? "texture_multisampled_" : "texture_") + t.dim + "<" + t.sampled + ">";
  }
  if (t.kind === "sampler") return t.comparison ? "sampler_comparison" : "sampler";
  return "void";
}

function scalarBytes(s: ScalarKind): number {
  return s === "f16" ? 2 : 4;
}

function roundUp(align: number, value: number): number {
  return Math.ceil(value / align) * align;
}

export function alignOf(t: Type): number {
  if (t.kind === "scalar") return scalarBytes(t.scalar);
  if (t.kind === "vector") {
    const b = scalarBytes(t.scalar);
    return t.size === 2 ? 2 * b : 4 * b;
  }
  if (t.kind === "matrix") return alignOf(vectorType(t.rows, t.scalar));
  if (t.kind === "array") return alignOf(t.elem);
  if (t.kind === "struct") return t.align;
  return 1;
}

export function wgslSizeOf(t: Type): number {
  if (t.kind === "scalar") return scalarBytes(t.scalar);
  if (t.kind === "vector") return t.size * scalarBytes(t.scalar);
  if (t.kind === "matrix") {
    const col = vectorType(t.rows, t.scalar);
    return t.cols * roundUp(alignOf(col), wgslSizeOf(col));
  }
  if (t.kind === "array") return t.count * arrayStride(t);
  if (t.kind === "struct") return t.size;
  return 0;
}

export function arrayStride(t: ArrayType): number {
  return roundUp(alignOf(t.elem), wgslSizeOf(t.elem));
}

// Types that can live in a uniform or storage buffer: bool is not host-shareable.
export function isHostShareable(t: Type): boolean {
  if (t.kind === "scalar") return t.scalar === "i32" || t.scalar === "u32" || t.scalar === "f32" || t.scalar === "f16";
  if (t.kind === "vector" || t.kind === "matrix") return t.scalar !== "bool";
  if (t.kind === "array") return isHostShareable(t.elem);
  if (t.kind === "struct") {
    for (let i = 0; i < t.members.length; i++) {
      if (!isHostShareable(t.members[i]!.ty)) return false;
    }
    return true;
  }
  return false;
}

export function isConstructible(t: Type): boolean {
  if (t.kind === "scalar" || t.kind === "vector" || t.kind === "matrix") return true;
  if (t.kind === "array") return t.count > 0 && isConstructible(t.elem);
  if (t.kind === "struct") {
    for (let i = 0; i < t.members.length; i++) {
      if (!isConstructible(t.members[i]!.ty)) return false;
    }
    return true;
  }
  return false;
}

export { roundUp };

// Typed constructors: object literals of a union type get no typed layout from
// ntsc, so union members are always built through their own interface.
export function arrayType(elem: Type, count: number): ArrayType {
  const t: ArrayType = { kind: "array", elem, count };
  return t;
}

export function samplerType(comparison: boolean): SamplerType {
  const t: SamplerType = { kind: "sampler", comparison };
  return t;
}

export function textureTypeOf(
  dim: string,
  sampled: ScalarKind,
  depth: boolean,
  multisampled: boolean,
  storageFormat: string,
  access: string,
): TextureType {
  const t: TextureType = { kind: "texture", dim, sampled, depth, multisampled, storageFormat, access };
  return t;
}
