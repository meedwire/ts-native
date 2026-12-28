/** Whether a type is a typed array: of the standard library, of the native types, or one of the runtime's own classes. */
import ts from "typescript";
import { typeIs } from "./type-is.ts";
import type { TypedElementKind } from "../ir/nodes.ts";

const TYPED_ARRAY_TYPE_NAMES = new Set([
  "Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array", "Int32Array", "Uint32Array",
  "Float32Array", "Float64Array", "Buffer",
]);
const TYPED_ARRAY_RUNTIME_CLASS = /^__ntsc_(TypedArray|Int8Array|Uint8Array|Uint8ClampedArray|Int16Array|Uint16Array|Int32Array|Uint32Array|Float32Array|Float64Array|Buffer|buffer_Buffer)$/;

export function typeIsTypedArray(type: ts.Type, checker: ts.TypeChecker, depth: number): boolean {
  if (depth > 8) return false;
  return typeIs(type, (part) => {
    const symbol = part.getSymbol() ?? part.aliasSymbol;
    if (symbol) {
      const name = symbol.getName();
      if (TYPED_ARRAY_RUNTIME_CLASS.test(name)) return true;
      // A declaration of the standard library or of the native types (not a program class named Buffer).
      if (TYPED_ARRAY_TYPE_NAMES.has(name) && (symbol.declarations ?? []).some((declaration) => declaration.getSourceFile().isDeclarationFile)) return true;
    }
    return part.isClassOrInterface() && checker.getBaseTypes(part).some((base) => typeIsTypedArray(base, checker, depth + 1));
  });
}

const INTEGER_ELEMENT_KINDS: ReadonlyMap<string, TypedElementKind> = new Map([
  ["Int8Array", "i8"], ["Uint8Array", "u8"], ["Uint8ClampedArray", "u8c"], ["Int16Array", "i16"],
  ["Uint16Array", "u16"], ["Int32Array", "i32"], ["Uint32Array", "u32"], ["Buffer", "u8"],
]);

/** The element type every value of `type` has when it is an integer typed array (or a class extending one), else `any`. */
export function typedElementKind(type: ts.Type, checker: ts.TypeChecker, depth = 0): TypedElementKind {
  if (depth > 8) return "any";
  if (type.isUnion()) {
    const [first = "any", ...rest] = type.types.map((member) => typedElementKind(member, checker, depth + 1));
    return rest.every((kind) => kind === first) ? first : "any";
  }
  const symbol = type.getSymbol() ?? type.aliasSymbol;
  if (symbol) {
    const name = symbol.getName();
    const runtime = INTEGER_ELEMENT_KINDS.get(name.replace(/^__ntsc_(buffer_)?/, ""));
    if (runtime !== undefined && (TYPED_ARRAY_RUNTIME_CLASS.test(name) ||
      (symbol.declarations ?? []).some((declaration) => declaration.getSourceFile().isDeclarationFile))) return runtime;
  }
  if (!type.isClassOrInterface()) return "any";
  const [base] = checker.getBaseTypes(type);
  return base === undefined ? "any" : typedElementKind(base, checker, depth + 1);
}
