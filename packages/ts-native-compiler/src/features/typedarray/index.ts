/**
 * Typed arrays feature orchestrator (`ArrayBuffer`, `Uint8Array`, ...,
 * `DataView` of the standard library).
 *
 * Weaves `runtime/index.ts` when a source of the program or of a woven runtime
 * names one of the globals (`new Uint8Array(4)`, `x instanceof ArrayBuffer`,
 * `class Buffer extends Uint8Array`). The lowering maps the globals to the
 * runtime's classes and element access to its element functions.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeTypedArrayRuntimeCapabilities } from "../../runtime/capability-types.ts";
import { lowerSelfHostedRuntimeSystemCalls } from "../ffi/self-hosted-runtime.ts";
import type { FeatureModule } from "../contracts.ts";

const TYPED_ARRAY_GLOBAL_NAMES = new Set([
  "ArrayBuffer", "DataView", "Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array",
  "Int32Array", "Uint32Array", "Float32Array", "Float64Array",
]);

interface TypedArrayBindings {
  used: boolean;
}

/**
 * A reference to one of the globals, declared by the standard library. A type counts: `(xs: Uint8Array) => xs[0]`
 * is compiled to a call of the runtime even in a program that never creates one (what is not used leaves with the dead code).
 */
export function sourceUsesTypedArrays(source: ts.SourceFile, checker: ts.TypeChecker | undefined): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isIdentifier(node) && TYPED_ARRAY_GLOBAL_NAMES.has(node.text)) {
      const parent = node.parent;
      const isName = parent !== undefined && (ts.isPropertyAccessExpression(parent) && parent.name === node ||
        ts.isPropertyAssignment(parent) && parent.name === node || ts.isImportSpecifier(parent));
      if (!isName) {
        const declaration = checker?.getSymbolAtLocation(node)?.declarations?.[0];
        if (declaration === undefined || declaration.getSourceFile().hasNoDefaultLib) {
          found = true;
          return;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

export const nativeTypedArrayFeature: FeatureModule<TypedArrayBindings, NativeTypedArrayRuntimeCapabilities> = {
  id: "native:typedarray",
  collectBindings(program: ts.Program): TypedArrayBindings {
    const checker = program.getTypeChecker();
    return {
      used: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceUsesTypedArrays(source, checker)),
    };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.used) params.manifest.nativeTypedArray.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeSources(params): void {
    for (const source of params.orderedSources) {
      if (sourceUsesTypedArrays(source, params.checkerByFile.get(source.fileName))) {
        params.manifest.nativeTypedArray.used = true;
        return;
      }
    }
  },
  runtimeCapabilitiesFromManifest(params): NativeTypedArrayRuntimeCapabilities {
    return params.manifest.nativeTypedArray;
  },
  runtimeModules(params) {
    if (!params.capabilities.used) return [];
    return [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
  },
  transformStatements(params) {
    if (params.runtimeModules.length === 0) return params.statements;
    return lowerSelfHostedRuntimeSystemCalls({
      statements: params.statements,
      orderedSources: params.orderedSources,
      checker: params.checker,
      topLevelRenames: params.topLevelRenames,
    });
  },
  extendSkipNames(): void {},
};
