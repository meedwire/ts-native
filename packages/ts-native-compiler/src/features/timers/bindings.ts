/**
 * Native timers binding discovery.
 */
import ts from "typescript";

export interface NativeTimersBindings {
  hasNativeTimers: boolean;
  nativeTimeoutNames: Set<string>;
  setTimeoutNames: Set<string>;
  clearTimeoutNames: Set<string>;
  setIntervalNames: Set<string>;
  clearIntervalNames: Set<string>;
  setImmediateNames: Set<string>;
  clearImmediateNames: Set<string>;
}

function createEmptyNativeTimersBindings(): NativeTimersBindings {
  return {
    hasNativeTimers: false,
    nativeTimeoutNames: new Set<string>(),
    setTimeoutNames: new Set<string>(),
    clearTimeoutNames: new Set<string>(),
    setIntervalNames: new Set<string>(),
    clearIntervalNames: new Set<string>(),
    setImmediateNames: new Set<string>(),
    clearImmediateNames: new Set<string>(),
  };
}

function collectTimersNamedImport(
  bindings: NativeTimersBindings,
  imported: string,
  localName: string,
): void {
  switch (imported) {
    case "NativeTimeout":
      bindings.nativeTimeoutNames.add(localName);
      break;
    case "setTimeout":
      bindings.setTimeoutNames.add(localName);
      break;
    case "clearTimeout":
      bindings.clearTimeoutNames.add(localName);
      break;
    case "setInterval":
      bindings.setIntervalNames.add(localName);
      break;
    case "clearInterval":
      bindings.clearIntervalNames.add(localName);
      break;
    case "setImmediate":
      bindings.setImmediateNames.add(localName);
      break;
    case "clearImmediate":
      bindings.clearImmediateNames.add(localName);
      break;
    default:
      break;
  }
}

export function collectNativeTimersBindings(
  sourceFile: ts.SourceFile,
): NativeTimersBindings {
  const bindings = createEmptyNativeTimersBindings();

  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isImportDeclaration(node)) return;
    const spec = node.moduleSpecifier;
    if (!ts.isStringLiteral(spec) || spec.text !== "native:timers") return;
    bindings.hasNativeTimers = true;
    const named = node.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) return;
    for (const entry of named.elements) {
      const imported = entry.propertyName?.text ?? entry.name.text;
      collectTimersNamedImport(bindings, imported, entry.name.text);
    }
  });

  return bindings;
}

export function collectGlobalNativeTimersBindings(
  program: ts.Program,
): NativeTimersBindings {
  const acc = createEmptyNativeTimersBindings();
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    const next = collectNativeTimersBindings(sf);
    if (!next.hasNativeTimers) continue;
    acc.hasNativeTimers = true;
    for (const setName of Object.keys(next) as Array<keyof NativeTimersBindings>) {
      const value = next[setName];
      if (value instanceof Set) {
        for (const name of value) {
          (acc[setName] as Set<string>).add(name);
        }
      }
    }
  }
  return acc;
}
