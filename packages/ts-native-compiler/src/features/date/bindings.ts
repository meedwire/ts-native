/**
 * Native date binding discovery + runtime module loader.
 */
import ts from "typescript";
import { readFileSync } from "fs";
import { resolve } from "path";

export interface NativeDateBindings {
  hasNativeDate: boolean;
  dateNames: Set<string>;
}

export function collectNativeDateBindings(
  sourceFile: ts.SourceFile,
): NativeDateBindings {
  const bindings: NativeDateBindings = {
    hasNativeDate: false,
    dateNames: new Set<string>(),
  };

  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isImportDeclaration(node)) return;
    const spec = node.moduleSpecifier;
    if (!ts.isStringLiteral(spec) || spec.text !== "native:date") return;
    bindings.hasNativeDate = true;
    const named = node.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) return;
    for (const entry of named.elements) {
      const exported = entry.propertyName?.text ?? entry.name.text;
      if (exported !== "Date") continue;
      bindings.dateNames.add(entry.name.text);
    }
  });

  return bindings;
}

export function collectGlobalNativeDateBindings(
  program: ts.Program,
): NativeDateBindings {
  const result: NativeDateBindings = {
    hasNativeDate: false,
    dateNames: new Set<string>(),
  };
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    const bindings = collectNativeDateBindings(sf);
    if (!bindings.hasNativeDate) continue;
    result.hasNativeDate = true;
    for (const name of bindings.dateNames) result.dateNames.add(name);
  }
  return result;
}

