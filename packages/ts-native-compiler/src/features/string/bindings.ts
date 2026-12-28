/**
 * Native string activation binding discovery.
 */
import ts from "typescript";
import type { StringUnicodeRuntime } from "../../runtime/capability-types.ts";

export interface NativeStringBindings {
  hasNativeString: boolean;
  /** A source calls a string method on a receiver typed any/unknown (runtime/dynamic.ts, §225). */
  dynamicMethods?: boolean;
  /** The runtimes of `toLowerCase`, `normalize` and `localeCompare` that the program calls. */
  unicode?: StringUnicodeRuntime[];
}

export function collectNativeStringBindings(
  sourceFile: ts.SourceFile,
): NativeStringBindings {
  const bindings: NativeStringBindings = {
    hasNativeString: false,
  };

  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isImportDeclaration(node)) return;
    const spec = node.moduleSpecifier;
    if (!ts.isStringLiteral(spec) || spec.text !== "native:string") return;
    bindings.hasNativeString = true;
  });

  return bindings;
}

export function collectGlobalNativeStringBindings(
  program: ts.Program,
): NativeStringBindings {
  const result: NativeStringBindings = {
    hasNativeString: false,
  };
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    const bindings = collectNativeStringBindings(sf);
    if (bindings.hasNativeString) {
      result.hasNativeString = true;
      break;
    }
  }
  return result;
}
