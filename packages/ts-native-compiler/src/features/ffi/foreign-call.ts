/** What a call of a C function says about it: the types that the program wrote in `const f = lib.fn<(at: ptr) => utf8>("f")`. */
import ts from "typescript";
import type { IRFfiType } from "../../ir/nodes.ts";
import { classifyFfiType, isNativeFfiDeclaration } from "./bindings.ts";

/** The signature of the C function that `call` calls, or null when it calls another thing. */
export function foreignSignature(call: ts.CallExpression, checker: ts.TypeChecker): ts.FunctionTypeNode | null {
  const signature = checker.getResolvedSignature(call)?.declaration;
  if (signature === undefined || !ts.isFunctionTypeNode(signature)) return null;
  const made = signature.parent;
  if (!ts.isCallExpression(made) || !ts.isPropertyAccessExpression(made.expression)) return null;
  return isNativeFfiDeclaration(checker.getSymbolAtLocation(made.expression.name)?.declarations?.[0]) ? signature : null;
}

/** The C function answers with a text and its type does not say that there may be none. */
export function answersText(signature: ts.FunctionTypeNode, checker: ts.TypeChecker): boolean {
  const type = classifyFfiType(signature.type, checker);
  return type?.kind === "utf8" && type.typeName !== "utf8 | null";
}

/** An integer of C narrower than an address in a 64-bit system; `number` is one of 32 bits. */
export function isNarrowInteger(type: IRFfiType | null): boolean {
  return type?.kind === "integer" && type.typeName !== "usize" && type.typeName !== "isize";
}

/** The parameter of the C function that gets the argument `index` of `call`, when it is an integer too narrow for an address. */
export function narrowParameter(call: ts.CallExpression, index: number, checker: ts.TypeChecker): ts.ParameterDeclaration | null {
  const parameter = foreignSignature(call, checker)?.parameters[index];
  return parameter !== undefined && isNarrowInteger(classifyFfiType(parameter.type, checker, new Set(), true)) ? parameter : null;
}
