/**
 * Native JSON feature orchestrator.
 */
import ts from "typescript";
import { resolve } from "path";
import { resolveNativeJsonPass } from "./resolve-pass.ts";
import type { NativeJsonRuntimeCapabilities } from "../../runtime/capability-types.ts";
import {
  collectGlobalNativeJsonBindings,
  type NativeJsonBindings,
} from "./bindings.ts";
import type { FeatureModule } from "../contracts.ts";
import { namesJsonReader } from "./reader.ts";

export type { NativeJsonBindings } from "./bindings.ts";

function isImportIdentifier(node: ts.Identifier): boolean {
  return (
    ts.isImportClause(node.parent) ||
    ts.isImportSpecifier(node.parent) ||
    ts.isNamespaceImport(node.parent)
  );
}

function collectSourceJsonCapabilities(params: {
  sourceFile: ts.SourceFile;
  bindings: NativeJsonBindings;
  caps: NativeJsonRuntimeCapabilities;
}): void {
  if (!params.bindings.hasNativeJson) return;

  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      params.bindings.jsonNames.has(node.expression.text) &&
      !isImportIdentifier(node.expression)
    ) {
      const isCall =
        ts.isCallExpression(node.parent) && node.parent.expression === node;
      if (node.name.text === "stringify") {
        params.caps.stringify = true;
        if (isCall && ts.isCallExpression(node.parent) && node.parent.arguments.length > 1) {
          params.caps.stringifyExtended = true;
        }
      } else if (node.name.text === "parse") {
        params.caps.parse = true;
        if (isCall && ts.isCallExpression(node.parent)) {
          if ((node.parent.typeArguments?.length ?? 0) > 0) {
            params.caps.parseTyped = true;
          }
          if (node.parent.arguments.length > 1) {
            params.caps.parseReviver = true;
          }
        }
      } else if (!isCall) {
        params.caps.stringify = true;
        params.caps.parse = true;
        params.caps.stringifyExtended = true;
        params.caps.parseTyped = true;
        params.caps.parseReviver = true;
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(params.sourceFile);
}

export const nativeJsonFeature: FeatureModule<
  NativeJsonBindings,
  NativeJsonRuntimeCapabilities
> = {
  id: "native:json",
  collectBindings(program: ts.Program): NativeJsonBindings {
    return collectGlobalNativeJsonBindings(program);
  },
  collectRuntimeCapabilities(params): void {
    if (!params.bindings.hasNativeJson) return;
    for (const sourceFile of params.orderedSources) {
      collectSourceJsonCapabilities({
        sourceFile,
        bindings: params.bindings,
        caps: params.manifest.nativeJson,
      });
    }
    if (namesJsonReader(params.orderedSources)) {
      params.manifest.nativeJson.parse = true;
      params.manifest.nativeJson.parseTyped = true;
    }
  },
  // Another runtime (native:child_process's IPC) may import the parse/stringify
  // entry points by name: the program itself need not use JSON.
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    for (const name of params.importedNames) {
      if (name === "__ntsc_json_stringify_api") params.manifest.nativeJson.stringify = true;
      else if (name.startsWith("__ntsc_json_")) params.manifest.nativeJson.parse = true;
    }
  },
  runtimeCapabilitiesFromManifest(params): NativeJsonRuntimeCapabilities {
    return params.manifest.nativeJson;
  },
  runtimeModules(params) {
    const caps = params.capabilities;
    if (!params.bindings.hasNativeJson && !caps.stringify && !caps.parse && !caps.parseTyped && !caps.parseReviver && !caps.stringifyExtended) return [];
    const modules = [];
    if (params.capabilities.stringify) {
      modules.push({ entryPath: resolve(import.meta.dir, "runtime/stringify.ts") });
    }
    if (
      params.capabilities.parse ||
      params.capabilities.parseTyped ||
      params.capabilities.parseReviver ||
      params.capabilities.stringifyExtended
    ) {
      modules.push({ entryPath: resolve(import.meta.dir, "runtime/parse.ts") });
    }
    return modules;
  },
  transformStatements(params) {
    return resolveNativeJsonPass({
      statements: params.statements,
      checker: params.checker,
      orderedSources: params.orderedSources,
      readerNames: params.bindings.readerNames,
    });
  },
  extendSkipNames(namesToSkip, bindings): void {
    for (const name of [...bindings.jsonNames, ...bindings.readerNames]) {
      namesToSkip.add(name);
    }
  },
};
