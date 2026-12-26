/**
 * native:array feature orchestrator.
 *
 * Array methods (push, pop) are core JS, always active — no import required.
 * This feature module wires features/array/resolve-pass.ts into the pipeline.
 */
import ts from "typescript";
import { resolve } from "path";
import { resolveNativeArrayPass, sourceUsesArrayRuntime } from "./resolve-pass.ts";
import type { NativeArrayRuntimeCapabilities } from "../../runtime/capability-types.ts";
import { writesIterator } from "../../parser/own-iterator.ts";
import type { FeatureModule } from "../contracts.ts";

interface ArrayBindings {
  /** An Array.prototype method of the runtime (or `push(...xs)`) is called on an array. */
  usesRuntimeMethods: boolean;
}

/** `[...xs]` or `f(...xs)` anywhere in the source. */
function sourceSpreadsArray(sourceFile: ts.SourceFile): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isSpreadElement(node)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

export const nativeArrayFeature: FeatureModule<
  ArrayBindings,
  NativeArrayRuntimeCapabilities
> = {
  id: "native:array",
  collectBindings(program: ts.Program): ArrayBindings {
    const checker = program.getTypeChecker();
    return {
      usesRuntimeMethods: program.getSourceFiles().some((source) =>
        !source.isDeclarationFile && sourceUsesArrayRuntime(source, checker)
      ),
    };
  },
  collectRuntimeCapabilities(params): void {
    // push/pop/splice are set by augmentRuntimeCapabilityManifestFromStatements
    // when it detects __ntsc_array_push_native / __ntsc_array_pop_native calls.
    if (params.bindings.usesRuntimeMethods || params.orderedSources.some(sourceSpreadsArray)) {
      params.manifest.nativeArray.runtime = true;
    }
    params.manifest.nativeArray.iterators = params.orderedSources.some(writesIterator);
  },
  collectRuntimeCapabilitiesFromRuntimeSources(params): void {
    const uses = params.orderedSources.some((source) => {
      const checker = params.checkerByFile.get(source.fileName);
      return sourceSpreadsArray(source) || (checker !== undefined && sourceUsesArrayRuntime(source, checker));
    });
    if (uses) params.manifest.nativeArray.runtime = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeArrayRuntimeCapabilities {
    return params.manifest.nativeArray;
  },
  runtimeModules(params) {
    const { runtime, iterators } = params.capabilities;
    return [...(runtime ? ["runtime/index.ts"] : []), ...(iterators ? ["runtime/iterator.ts"] : [])].map((path) => ({ entryPath: resolve(import.meta.dir, path) }));
  },
  transformStatements(params) {
    return resolveNativeArrayPass({
      statements: params.statements,
      checker: params.checker,
      checkerByFile: params.checkerByFile,
      orderedSources: params.orderedSources,
    });
  },
  extendSkipNames(): void {},
};
