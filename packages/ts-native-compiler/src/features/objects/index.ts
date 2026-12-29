/**
 * Native objects feature orchestrator.
 *
 * Also weaves the runtime of properties added after an object was created
 * (`runtime/expando.ts`) into executables whose sources write a property through
 * a receiver typed with a string index signature (`Record<string, T>`), the
 * typed way to reach a key an object's shape does not have, or write one on a function, or that use
 * `delete` (the runtime removes the key; see `__ntsc_object_delete`), and the
 * one of `get`/`set` in an object literal (`runtime/accessors.ts`) into those that write one.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeObjectsRuntimeCapabilities } from "../../runtime/capability-types.ts";
import { lowerSelfHostedRuntimeSystemCalls } from "../ffi/self-hosted-runtime.ts";
import type { FeatureModule } from "../contracts.ts";
import { writesLiteralAccessor } from "../../parser/literal-accessor.ts";

export interface NativeObjectsBindings {
  hasNativeObjects: boolean;
  getObjectName: string | null;
  /** A user source writes a property through a string-index-signature receiver. */
  writesIndexSignatureProperty: boolean;
  /** A user source writes `get`/`set` in an object literal. */
  hasLiteralAccessor: boolean;
}

function collectNativeObjectsGetObject(sourceFile: ts.SourceFile): string | null {
  let name: string | null = null;
  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isImportDeclaration(node)) return;
    const spec = node.moduleSpecifier;
    if (!ts.isStringLiteral(spec) || spec.text !== "native:objects") return;
    const bind = node.importClause?.namedBindings;
    if (!bind || !ts.isNamedImports(bind)) return;
    const entry = bind.elements.find(
      (e) =>
        (e.propertyName ? e.propertyName.getText(sourceFile) : e.name.getText(sourceFile)) ===
        "getObject",
    );
    if (entry) name = entry.name.getText(sourceFile);
  });
  return name;
}

function isAssignmentOperator(kind: ts.SyntaxKind): boolean {
  return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;
}

/** The native:ts write by key name (Object.assign, object spread): it may add a key. */
const DYNAMIC_PROPERTY_WRITE_APIS = new Set(["__ntsc_json_plain_set_property_api"]);

/** `x.k = v` where `k` is declared only by an interface merged into x's class (KNOWN_ISSUES §122). */
function writesInterfacePropertyOfClass(target: ts.PropertyAccessExpression, receiver: ts.Type, checker: ts.TypeChecker): boolean {
  const declarations = checker.getSymbolAtLocation(target.name)?.declarations ?? [];
  if (declarations.length === 0) return false;
  const onlyInterface = declarations.every((declaration) =>
    ts.isPropertySignature(declaration) && ts.isInterfaceDeclaration(declaration.parent));
  if (!onlyInterface) return false;
  const classes = (receiver.getSymbol()?.declarations ?? []).filter((declaration) => ts.isClassDeclaration(declaration));
  return classes.length > 0;
}

/**
 * A property write whose receiver's type has a string index signature or is a
 * function's, or a write by key name through native:ts: either may add a key the shape lacks.
 * A `delete` counts too: it removes one.
 */
export function sourceWritesIndexSignatureProperty(source: ts.SourceFile, checker: ts.TypeChecker): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && DYNAMIC_PROPERTY_WRITE_APIS.has(node.expression.text)) {
      found = true;
      return;
    }
    // `delete o.k` removes a key: the runtime's descriptors do that.
    if (ts.isDeleteExpression(node)) {
      found = true;
      return;
    }
    if (ts.isBinaryExpression(node) && isAssignmentOperator(node.operatorToken.kind)) {
      const target = node.left;
      if (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) {
        const receiver = checker.getTypeAtLocation(target.expression);
        // A function starts without any property (KNOWN_ISSUES §610): each one written on it is added.
        if (checker.getIndexInfoOfType(receiver, ts.IndexKind.String) !== undefined || checker.getSignaturesOfType(receiver, ts.SignatureKind.Call).length > 0) {
          found = true;
          return;
        }
        // A property an interface adds to a class (`declare module` augmenting
        // a runtime class): the class's objects have no slot for it.
        if (ts.isPropertyAccessExpression(target) && writesInterfacePropertyOfClass(target, receiver, checker)) {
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

export const nativeObjectsFeature: FeatureModule<NativeObjectsBindings, NativeObjectsRuntimeCapabilities> = {
  id: "native:objects",
  collectBindings(program: ts.Program): NativeObjectsBindings {
    const checker = program.getTypeChecker();
    const sources = program.getSourceFiles().filter((sf) => !sf.isDeclarationFile);
    const writesIndexSignatureProperty = sources.some((sf) => sourceWritesIndexSignatureProperty(sf, checker));
    const hasLiteralAccessor = sources.some(writesLiteralAccessor);
    for (const sf of sources) {
      const getObjectName = collectNativeObjectsGetObject(sf);
      if (getObjectName) {
        return { hasNativeObjects: true, getObjectName, writesIndexSignatureProperty, hasLiteralAccessor };
      }
    }
    return { hasNativeObjects: false, getObjectName: null, writesIndexSignatureProperty, hasLiteralAccessor };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.writesIndexSignatureProperty) params.manifest.nativeObjects.expando = true;
    if (params.bindings.hasLiteralAccessor) params.manifest.nativeObjects.accessors = true;
  },
  collectRuntimeCapabilitiesFromRuntimeSources(params): void {
    for (const source of params.orderedSources) {
      const checker = params.checkerByFile.get(source.fileName);
      if (checker && sourceWritesIndexSignatureProperty(source, checker)) {
        params.manifest.nativeObjects.expando = true;
        return;
      }
    }
  },
  runtimeCapabilitiesFromManifest(params): NativeObjectsRuntimeCapabilities {
    return params.manifest.nativeObjects;
  },
  runtimeModules(params) {
    const entries: string[] = [];
    if (params.capabilities.expando) entries.push("runtime/expando.ts");
    if (params.capabilities.accessors) entries.push("runtime/accessors.ts");
    return entries.map((entry) => ({ entryPath: resolve(import.meta.dir, entry) }));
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
