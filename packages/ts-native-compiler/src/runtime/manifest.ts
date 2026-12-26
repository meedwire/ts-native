/**
 * Runtime capability manifest builder.
 *
 * Keeps native runtime injection sliced by actual source/IR usage.
 */
import ts from "typescript";
import type { IRNode, TopLevelStmt } from "../ir/nodes.ts";
import type { FeatureState } from "../features/contracts.ts";
import {
  createEmptyRuntimeCapabilityManifest,
  type RuntimeCapabilityManifest,
} from "./capability-types.ts";
import {
  NATIVE_TS_ERROR_INTRINSICS,
  NATIVE_TS_ARRAY_INTRINSICS,
  NATIVE_TS_ASYNC_INTRINSICS,
  NATIVE_TS_JSON_INTRINSICS,
} from "../features/ts/catalog.ts";

function visitDynamicNode(
  node: IRNode,
  manifest: RuntimeCapabilityManifest,
  nativeObjectNamesToSkip: Set<string>,
): void {
  const propertyUsesIndex = (property: string | IRNode): boolean => {
    if (typeof property === "string") {
      if (property === "length" || property === "raw" || property === "message") {
        return false;
      }
      return /^-?\d+$/.test(property);
    }
    if (property.kind === "Literal") return true;
    if (property.kind === "StringLiteral") return /^-?\d+$/.test(property.value);
    return true;
  };

  switch (node.kind) {
    case "ObjectLiteral":
      manifest.dynamic.heapCore = true;
      manifest.dynamic.shapeDescriptors = true;
      manifest.dynamic.objectLiteral = true;
      for (const property of node.properties) {
        visitDynamicNode(property.value, manifest, nativeObjectNamesToSkip);
      }
      return;
    case "ArrayLiteral":
      manifest.dynamic.heapCore = true;
      manifest.dynamic.arrayLiteral = true;
      for (const element of node.elements) {
        visitDynamicNode(element, manifest, nativeObjectNamesToSkip);
      }
      return;
    case "Closure":
      manifest.dynamic.heapCore = true;
      manifest.dynamic.closureObject = true;
      manifest.dynamic.closure = true;
      visitDynamicNode(node.environment, manifest, nativeObjectNamesToSkip);
      return;
    case "NewError":
      manifest.dynamic.heapCore = true;
      manifest.dynamic.errorObject = true;
      return;
    case "MemberAccess":
      if (node.typedDispatch) {
        visitDynamicNode(node.object, manifest, nativeObjectNamesToSkip);
        if (typeof node.property !== "string") {
          visitDynamicNode(node.property, manifest, nativeObjectNamesToSkip);
        }
        return;
      }
      if (
        node.object.kind === "Identifier" &&
        nativeObjectNamesToSkip.has(node.object.name)
      ) {
        return;
      }
      manifest.dynamic.heapCore = true;
      manifest.dynamic.memberAccess = true;
      if (propertyUsesIndex(node.property)) {
        manifest.dynamic.indexRead = true;
      } else {
        manifest.dynamic.propertyRead = true;
      }
      visitDynamicNode(node.object, manifest, nativeObjectNamesToSkip);
      if (typeof node.property !== "string") {
        visitDynamicNode(node.property, manifest, nativeObjectNamesToSkip);
      }
      return;
    case "LoadField":
      visitDynamicNode(node.object, manifest, nativeObjectNamesToSkip);
      return;
    case "StoreField":
      visitDynamicNode(node.object, manifest, nativeObjectNamesToSkip);
      visitDynamicNode(node.value, manifest, nativeObjectNamesToSkip);
      return;
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      visitDynamicNode(node.object, manifest, nativeObjectNamesToSkip);
      return;
    case "Binary":
      visitDynamicNode(node.left, manifest, nativeObjectNamesToSkip);
      visitDynamicNode(node.right, manifest, nativeObjectNamesToSkip);
      return;
    case "Unary":
      visitDynamicNode(node.operand, manifest, nativeObjectNamesToSkip);
      return;
    case "Assignment":
      visitDynamicNode(node.target, manifest, nativeObjectNamesToSkip);
      visitDynamicNode(node.value, manifest, nativeObjectNamesToSkip);
      return;
    case "Call":
      if (node.callee.kind === "Identifier") {
        if (node.callee.name === NATIVE_TS_ARRAY_INTRINSICS.pushNative) {
          manifest.nativeArray.push = true;
        } else if (node.callee.name === NATIVE_TS_ARRAY_INTRINSICS.popNative) {
          manifest.nativeArray.pop = true;
        } else if (node.callee.name === NATIVE_TS_ARRAY_INTRINSICS.spliceNative) {
          manifest.nativeArray.splice = true;
          manifest.dynamic.arrayLiteral = true;
        } else if (node.callee.name === NATIVE_TS_JSON_INTRINSICS.valueKindApi) {
          manifest.nativeJson.valueKind = true;
        } else if (node.callee.name === NATIVE_TS_ERROR_INTRINSICS.withMessage) {
          manifest.dynamic.heapCore = true;
          manifest.dynamic.errorObject = true;
        }
        if (
          node.callee.name === NATIVE_TS_ASYNC_INTRINSICS.allocFrame ||
          node.callee.name === NATIVE_TS_ASYNC_INTRINSICS.frameLoad ||
          node.callee.name === NATIVE_TS_ASYNC_INTRINSICS.frameStore
        ) {
          manifest.nativeAsync.hasAsync = true;
        }
      }
      visitDynamicNode(node.callee, manifest, nativeObjectNamesToSkip);
      for (const arg of node.args) visitDynamicNode(arg, manifest, nativeObjectNamesToSkip);
      return;
    case "Conditional":
      visitDynamicNode(node.condition, manifest, nativeObjectNamesToSkip);
      visitDynamicNode(node.consequent, manifest, nativeObjectNamesToSkip);
      visitDynamicNode(node.alternate, manifest, nativeObjectNamesToSkip);
      return;
    case "NullishCoalescing":
      visitDynamicNode(node.left, manifest, nativeObjectNamesToSkip);
      visitDynamicNode(node.right, manifest, nativeObjectNamesToSkip);
      return;
    case "TemplateLiteral":
      for (const expr of node.expressions) visitDynamicNode(expr, manifest, nativeObjectNamesToSkip);
      return;
    case "TaggedTemplate":
      visitDynamicNode(node.tag, manifest, nativeObjectNamesToSkip);
      for (const expr of node.expressions) visitDynamicNode(expr, manifest, nativeObjectNamesToSkip);
      return;
    default:
      return;
  }
}

function visitDynamicStmt(
  stmt: TopLevelStmt,
  manifest: RuntimeCapabilityManifest,
  nativeObjectNamesToSkip: Set<string>,
): void {
  switch (stmt.kind) {
    case "decl":
      visitDynamicNode(stmt.initializer, manifest, nativeObjectNamesToSkip);
      return;
    case "expr":
      visitDynamicNode(stmt.ir, manifest, nativeObjectNamesToSkip);
      return;
    case "if":
      visitDynamicNode(stmt.condition, manifest, nativeObjectNamesToSkip);
      for (const child of stmt.then) visitDynamicStmt(child, manifest, nativeObjectNamesToSkip);
      if (stmt.else) {
        for (const child of stmt.else) visitDynamicStmt(child, manifest, nativeObjectNamesToSkip);
      }
      return;
    case "for":
      for (const child of stmt.init) visitDynamicStmt(child, manifest, nativeObjectNamesToSkip);
      visitDynamicNode(stmt.condition, manifest, nativeObjectNamesToSkip);
      if (stmt.update) visitDynamicNode(stmt.update, manifest, nativeObjectNamesToSkip);
      for (const child of stmt.body) visitDynamicStmt(child, manifest, nativeObjectNamesToSkip);
      return;
    case "forIn":
      visitDynamicNode(stmt.object, manifest, nativeObjectNamesToSkip);
      for (const child of stmt.body) visitDynamicStmt(child, manifest, nativeObjectNamesToSkip);
      return;
    case "forOf":
      visitDynamicNode(stmt.iterable, manifest, nativeObjectNamesToSkip);
      for (const child of stmt.body) visitDynamicStmt(child, manifest, nativeObjectNamesToSkip);
      return;
    case "while":
    case "doWhile":
      visitDynamicNode(stmt.condition, manifest, nativeObjectNamesToSkip);
      for (const child of stmt.body) visitDynamicStmt(child, manifest, nativeObjectNamesToSkip);
      return;
    case "switch":
      visitDynamicNode(stmt.discriminant, manifest, nativeObjectNamesToSkip);
      for (const clause of stmt.clauses) {
        if (clause.type === "case") visitDynamicNode(clause.value, manifest, nativeObjectNamesToSkip);
        for (const child of clause.body) visitDynamicStmt(child, manifest, nativeObjectNamesToSkip);
      }
      return;
    case "try":
      for (const child of stmt.tryBody) visitDynamicStmt(child, manifest, nativeObjectNamesToSkip);
      if (stmt.catchClause) {
        for (const child of stmt.catchClause.body) {
          visitDynamicStmt(child, manifest, nativeObjectNamesToSkip);
        }
      }
      if (stmt.finallyBlock) {
        for (const child of stmt.finallyBlock) visitDynamicStmt(child, manifest, nativeObjectNamesToSkip);
      }
      return;
    case "throw":
      visitDynamicNode(stmt.expression, manifest, nativeObjectNamesToSkip);
      return;
    case "function":
      for (const child of stmt.body) visitDynamicStmt(child, manifest, nativeObjectNamesToSkip);
      return;
    case "return":
      if (stmt.value) visitDynamicNode(stmt.value, manifest, nativeObjectNamesToSkip);
      return;
    case "break":
    case "continue":
      return;
  }
}

export function collectRuntimeCapabilityManifest(params: {
  orderedSources: ts.SourceFile[];
  checker: ts.TypeChecker;
  featureStates: FeatureState[];
}): RuntimeCapabilityManifest {
  const checkerByFile = new Map(params.orderedSources.map((source) => [source.fileName, params.checker]));
  const manifest = createEmptyRuntimeCapabilityManifest();
  for (const state of params.featureStates) {
    state.feature.collectRuntimeCapabilities({
      manifest,
      orderedSources: params.orderedSources,
      checkerByFile,
      bindings: state.bindings,
      featureStates: params.featureStates,
    });
  }
  return manifest;
}

export function augmentRuntimeCapabilityManifestFromStatements(
  manifest: RuntimeCapabilityManifest,
  statements: TopLevelStmt[],
  nativeObjectNamesToSkip: Set<string> = new Set(),
): RuntimeCapabilityManifest {
  for (const stmt of statements) {
    visitDynamicStmt(stmt, manifest, nativeObjectNamesToSkip);
  }
  return manifest;
}
