/**
 * Receivers typed as a class or interface of a native module (`Map` of
 * native:map, `Set` and `NativeSetIterator` of native:set): the rewrite passes
 * recognize them by type, not only by the `new X()` they saw bound to a name,
 * so a parameter, a field or a call's result is rewritten too (KNOWN_ISSUES
 * §217, §224).
 */
import ts from "typescript";
import type { IRNode } from "../ir/nodes.ts";
import { sourceExpressionOf } from "./member-source.ts";

export interface SourceTypes {
  checker: ts.TypeChecker;
  /** A runtime module's AST belongs to its own program: its own checker types it. */
  checkerByFile?: ReadonlyMap<string, ts.TypeChecker>;
}

/** A class or interface named one of `names` declared in `declare module "<moduleName>"` (a union of it with null/undefined too). */
export function isNativeModuleType(type: ts.Type, names: readonly string[], moduleName: string): boolean {
  if (type.isUnion()) {
    const parts = type.types.filter((part) => (part.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) === 0);
    return parts.length > 0 && parts.every((part) => isNativeModuleType(part, names, moduleName));
  }
  const declaration = (type.getSymbol() ?? type.aliasSymbol)?.declarations?.[0];
  if (!declaration || !(ts.isClassDeclaration(declaration) || ts.isInterfaceDeclaration(declaration))) return false;
  if (!declaration.name || !names.includes(declaration.name.text)) return false;
  const module = declaration.parent?.parent;
  return module !== undefined && ts.isModuleDeclaration(module) && ts.isStringLiteral(module.name) && module.name.text === moduleName;
}

/** The expressions that stand for one expression of the source: `(kept = new Map()).set()`, `(await load()).get()`. */
const TYPED_RECEIVERS: ReadonlySet<IRNode["kind"]> = new Set<IRNode["kind"]>(["Identifier", "MemberAccess", "Call", "Assignment", "AwaitExpression"]);

/** The IR expression's source expression is typed as one of the module's `names`. */
export function hasNativeModuleType(node: IRNode, types: SourceTypes | null, names: readonly string[], moduleName: string): boolean {
  if (types === null || !TYPED_RECEIVERS.has(node.kind)) return false;
  const source = sourceExpressionOf(node);
  if (source === null) return false;
  const checker = types.checkerByFile?.get(source.getSourceFile().fileName) ?? types.checker;
  return isNativeModuleType(checker.getTypeAtLocation(source), names, moduleName);
}

/**
 * The values one of which an expression gives: `cond ? a : b`, `a ?? b`, `a || b`, `a && b`. Empty for any other expression. A side that is
 * `null` or `undefined` has no method to call, so it is left out.
 */
export function choicesOf(node: IRNode): readonly IRNode[] {
  const sides = node.kind === "Conditional" ? [node.consequent, node.alternate]
    : node.kind === "NullishCoalescing" || (node.kind === "Binary" && (node.op === "or" || node.op === "and")) ? [node.left, node.right]
    : [];
  return sides.filter((side) => side.kind !== "NullLiteral" && side.kind !== "UndefinedLiteral");
}
