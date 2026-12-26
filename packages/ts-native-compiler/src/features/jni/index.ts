/**
 * native:jni feature orchestrator.
 *
 * Provides the @jni.class / @jni.method decorator surface for compile-time
 * JNI binding synthesis. The parser lowers decorated classes directly to
 * IRFunctionDeclaration nodes with rawAbi:"jni"; this feature module handles
 * import detection and skip-name registration only.
 */
import ts from "typescript";
import type { FeatureModule } from "../contracts.ts";

export interface NativeJniBindings {
  hasNativeJni: boolean;
  /** Local names bound to the `jni` decorator object (e.g. "jni" or aliases). */
  jniDecoratorLocalNames: string[];
}

function collectNativeJniBindings(program: ts.Program): NativeJniBindings {
  const decoratorLocalNames = new Set<string>();
  let hasNativeJni = false;
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    for (const node of sf.statements) {
      if (!ts.isImportDeclaration(node)) continue;
      const spec = node.moduleSpecifier;
      if (!ts.isStringLiteral(spec) || spec.text !== "native:jni") continue;
      hasNativeJni = true;
      const clause = node.importClause;
      if (clause?.isTypeOnly) continue;
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const specifier of clause.namedBindings.elements) {
          if (specifier.isTypeOnly) continue;
          const importedName = (specifier.propertyName ?? specifier.name).text;
          if (importedName === "jni") {
            decoratorLocalNames.add(specifier.name.text);
          }
        }
      }
    }
  }
  return {
    hasNativeJni,
    jniDecoratorLocalNames: [...decoratorLocalNames],
  };
}

export const nativeJniFeature: FeatureModule<NativeJniBindings, {}> = {
  id: "native:jni",
  collectBindings(program: ts.Program): NativeJniBindings {
    return collectNativeJniBindings(program);
  },
  collectRuntimeCapabilities(): void {},
  runtimeCapabilitiesFromManifest() {
    return {};
  },
  runtimeModules() {
    return [];
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(namesToSkip, bindings): void {
    for (const localName of bindings.jniDecoratorLocalNames) {
      namesToSkip.add(localName);
    }
  },
};
