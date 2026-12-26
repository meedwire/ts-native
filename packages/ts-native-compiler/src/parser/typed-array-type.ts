/** Whether a type is a typed array: of the standard library, of the native types, or one of the runtime's own classes. */
import ts from "typescript";
import { typeIs } from "./type-is.ts";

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
