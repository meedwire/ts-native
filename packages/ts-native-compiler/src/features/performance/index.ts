/**
 * Native performance feature orchestrator.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativePerformanceRuntimeCapabilities } from "../../runtime/capability-types.ts";
import {
  collectGlobalNativePerformanceBindings,
  collectNativePerformanceBindings,
  type NativePerformanceBindings,
} from "./bindings.ts";
import type { FeatureModule } from "../contracts.ts";

export type { NativePerformanceBindings } from "./bindings.ts";

function isImportIdentifier(node: ts.Identifier): boolean {
  return (
    ts.isImportClause(node.parent) ||
    ts.isImportSpecifier(node.parent) ||
    ts.isNamespaceImport(node.parent)
  );
}

function markAllPerformanceCapabilities(
  caps: NativePerformanceRuntimeCapabilities,
): void {
  caps.fullObject = true;
  caps.now = true;
  caps.timeOrigin = true;
  caps.mark = true;
  caps.measure = true;
  caps.clearMarks = true;
  caps.clearMeasures = true;
  caps.getEntries = true;
  caps.getEntriesByType = true;
  caps.getEntriesByName = true;
}

function trackPerformancePropertyUsage(
  caps: NativePerformanceRuntimeCapabilities,
  property: string,
  isCall: boolean,
): void {
  switch (property) {
    case "now":
      caps.now = true;
      break;
    case "timeOrigin":
      caps.timeOrigin = true;
      break;
    case "mark":
      if (isCall) caps.mark = true;
      else markAllPerformanceCapabilities(caps);
      break;
    case "measure":
      if (isCall) caps.measure = true;
      else markAllPerformanceCapabilities(caps);
      break;
    case "clearMarks":
      if (isCall) caps.clearMarks = true;
      else markAllPerformanceCapabilities(caps);
      break;
    case "clearMeasures":
      if (isCall) caps.clearMeasures = true;
      else markAllPerformanceCapabilities(caps);
      break;
    case "getEntries":
      if (isCall) caps.getEntries = true;
      else markAllPerformanceCapabilities(caps);
      break;
    case "getEntriesByType":
      if (isCall) caps.getEntriesByType = true;
      else markAllPerformanceCapabilities(caps);
      break;
    case "getEntriesByName":
      if (isCall) caps.getEntriesByName = true;
      else markAllPerformanceCapabilities(caps);
      break;
    default:
      markAllPerformanceCapabilities(caps);
      break;
  }
}

/** The import of this file that `node` is a use of. The same name in another file, or of something closer, is not the clock. */
function importedAs(node: ts.Identifier, checker: ts.TypeChecker | undefined): string | null {
  if (isImportIdentifier(node)) return null;
  const symbol = ts.isShorthandPropertyAssignment(node.parent)
    ? checker?.getShorthandAssignmentValueSymbol(node.parent)
    : checker?.getSymbolAtLocation(node);
  const binding = symbol?.declarations?.find(ts.isImportSpecifier);
  if (!binding || binding.name.text !== node.text) return null;
  const from = binding.parent.parent.parent.moduleSpecifier;
  if (!ts.isStringLiteral(from) || from.text !== "native:performance") return null;
  return (binding.propertyName ?? binding.name).text;
}

function collectSourcePerformanceCapabilities(
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker | undefined,
  caps: NativePerformanceRuntimeCapabilities,
): void {
  if (!collectNativePerformanceBindings(sourceFile).hasNativePerformance) return;

  function visit(node: ts.Node): void {
    if (ts.isIdentifier(node)) {
      const imported = importedAs(node, checker);
      // Only this import makes an observer: the object of the clock does not lead to one.
      if (imported === "PerformanceObserver") caps.observer = true;
      if (imported !== "performance") return;
      if (ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node) {
        const isCall = ts.isCallExpression(node.parent.parent) && node.parent.parent.expression === node.parent;
        trackPerformancePropertyUsage(caps, node.parent.name.text, isCall);
      } else markAllPerformanceCapabilities(caps);
      return;
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
}

export const nativePerformanceFeature: FeatureModule<
  NativePerformanceBindings,
  NativePerformanceRuntimeCapabilities
> = {
  id: "native:performance",
  collectBindings(program: ts.Program): NativePerformanceBindings {
    return collectGlobalNativePerformanceBindings(program);
  },
  collectRuntimeCapabilities(params): void {
    const caps = params.manifest.nativePerformance;
    for (const sourceFile of params.orderedSources) {
      collectSourcePerformanceCapabilities(sourceFile, params.checkerByFile.get(sourceFile.fileName), caps);
    }
    if (!params.bindings.hasNativePerformance) return;
    if (!caps.now && !caps.timeOrigin) {
      caps.now = true;
    }
    if (caps.fullObject) {
      markAllPerformanceCapabilities(caps);
    }
  },
  runtimeCapabilitiesFromManifest(params): NativePerformanceRuntimeCapabilities {
    return params.manifest.nativePerformance;
  },
  runtimeModules(params) {
    if (!params.bindings.hasNativePerformance) return [];
    if (
      params.capabilities.mark ||
      params.capabilities.measure ||
      params.capabilities.clearMarks ||
      params.capabilities.clearMeasures ||
      params.capabilities.getEntries ||
      params.capabilities.getEntriesByType ||
      params.capabilities.getEntriesByName ||
      params.capabilities.observer
    ) {
      return [{ entryPath: resolve(import.meta.dir, "runtime/entries.ts") }];
    }
    if (params.capabilities.now && !params.capabilities.timeOrigin) {
      return [{ entryPath: resolve(import.meta.dir, "runtime/now.ts") }];
    }
    return [{ entryPath: resolve(import.meta.dir, "runtime/basic.ts") }];
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(namesToSkip, bindings): void {
    for (const n of bindings.performanceNames) {
      namesToSkip.add(n);
    }
  },
};
