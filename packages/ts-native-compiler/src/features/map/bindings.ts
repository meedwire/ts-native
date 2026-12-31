/**
 * Native map binding discovery.
 */
import ts from "typescript";
import { isMapGroupBy } from "../../parser/lower.ts";

export interface NativeMapBindings {
  hasNativeMap: boolean;
  mapNames: Set<string>;
  /** A source calls `Map.groupBy`. */
  groupsBy: boolean;
}

export function collectNativeMapBindings(
  sourceFile: ts.SourceFile,
): NativeMapBindings {
  const bindings: NativeMapBindings = {
    hasNativeMap: false,
    mapNames: new Set<string>(),
    groupsBy: false,
  };

  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isImportDeclaration(node)) return;
    const spec = node.moduleSpecifier;
    if (!ts.isStringLiteral(spec) || spec.text !== "native:map") return;
    bindings.hasNativeMap = true;
    const named = node.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) return;
    for (const entry of named.elements) {
      const exported = entry.propertyName?.text ?? entry.name.text;
      if (exported !== "Map") continue;
      bindings.mapNames.add(entry.name.text);
    }
  });

  return bindings;
}

function callsGroupBy(node: ts.Node, checker: ts.TypeChecker): boolean {
  return isMapGroupBy(node, checker) || ts.forEachChild(node, (child) => callsGroupBy(child, checker) || undefined) === true;
}

export function collectGlobalNativeMapBindings(
  program: ts.Program,
): NativeMapBindings {
  const result: NativeMapBindings = {
    hasNativeMap: false,
    mapNames: new Set<string>(),
    groupsBy: false,
  };
  const checker = program.getTypeChecker();
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    const bindings = collectNativeMapBindings(sf);
    if (!bindings.hasNativeMap) continue;
    result.hasNativeMap = true;
    for (const name of bindings.mapNames) result.mapNames.add(name);
    result.groupsBy ||= /\bgroupBy\b/.test(sf.text) && callsGroupBy(sf, checker);
  }
  return result;
}
