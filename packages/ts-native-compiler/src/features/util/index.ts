/**
 * native:util feature orchestrator.
 *
 * Weaves `runtime/index.ts` (inspect, format, debuglog, promisify) when a source
 * imports native:util. The default export is a plain object of the functions;
 * the named exports are the functions themselves. The TextEncoder/TextDecoder
 * globals (`runtime/encoding.ts`) are woven only when a source names one of them.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeUtilRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";

interface UtilBindings {
  imported: boolean;
  /** A source names TextEncoder or TextDecoder as a value. */
  usesEncoding: boolean;
}

/** Node's encoding globals and their runtime classes; ts-native-types declares them, the lowering maps the free identifier. */
export const TEXT_ENCODING_GLOBALS: Record<string, string> = {
  TextEncoder: "__ntsc_util_TextEncoder",
  TextDecoder: "__ntsc_util_TextDecoder",
};

/** An identifier naming one of those globals (declared by ts-native-types, not a binding of the program). */
export function isTextEncodingGlobal(identifier: ts.Identifier, checker: ts.TypeChecker | undefined): boolean {
  if (!Object.prototype.hasOwnProperty.call(TEXT_ENCODING_GLOBALS, identifier.text)) return false;
  const declaration = checker?.getSymbolAtLocation(identifier)?.declarations?.[0];
  return declaration !== undefined && declaration.getSourceFile().isDeclarationFile &&
    !declaration.getSourceFile().hasNoDefaultLib;
}

function sourceUsesEncoding(source: ts.SourceFile, checker: ts.TypeChecker): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    // A type position does not need the runtime; a value does (new, instanceof, extends).
    const heritage = ts.isExpressionWithTypeArguments(node) && ts.isHeritageClause(node.parent) &&
      node.parent.token === ts.SyntaxKind.ExtendsKeyword && ts.isClassLike(node.parent.parent);
    if (ts.isTypeNode(node) && !heritage) return;
    if (ts.isIdentifier(node) && isTextEncodingGlobal(node, checker)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function sourceImportsUtil(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:util" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativeUtilFeature: FeatureModule<UtilBindings, NativeUtilRuntimeCapabilities> = {
  id: "native:util",
  collectBindings(program: ts.Program): UtilBindings {
    const checker = program.getTypeChecker();
    const sources = program.getSourceFiles().filter((source) => !source.isDeclarationFile);
    return {
      imported: sources.some(sourceImportsUtil),
      usesEncoding: sources.some((source) => sourceUsesEncoding(source, checker)),
    };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeUtil.used = true;
    if (params.bindings.usesEncoding) params.manifest.nativeUtil.encoding = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeUtil.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeUtilRuntimeCapabilities {
    return params.manifest.nativeUtil;
  },
  runtimeModules(params) {
    const modules: { entryPath: string }[] = [];
    if (params.capabilities.used) modules.push({ entryPath: resolve(import.meta.dir, "runtime/index.ts") });
    if (params.bindings.usesEncoding || params.capabilities.encoding) modules.push({ entryPath: resolve(import.meta.dir, "runtime/encoding.ts") });
    return modules;
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(): void {},
};
