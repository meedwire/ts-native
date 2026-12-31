/**
 * native:util feature orchestrator.
 *
 * Each name a source imports weaves its own file of `runtime/` (PIECES), so a
 * program that only calls `format` does not carry `parseArgs`. The default export
 * is a plain object of the names it always had. The TextEncoder/TextDecoder globals
 * (`runtime/encoding.ts`) are woven when a source names one of them, too.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeUtilRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";
import type { MembersOf } from "../module-members.ts";

interface UtilBindings {
  /** The files of `runtime/` that the imports of the sources need. */
  pieces: Set<string>;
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

/** The file of `runtime/` that has each name; `inspect.ts` has the rest. */
const PIECES = new Map([
  ["default", "default"],
  ["promisify", "promisify"],
  ["_extend", "extend"],
  ["callbackify", "callbackify"],
  ["deprecate", "deprecate"],
  ["isDeepStrictEqual", "deep-equal"],
  ["parseArgs", "parse-args"],
  ["stripVTControlCharacters", "strip-vt"],
  ["styleText", "style-text"],
  ["types", "types"],
  ["TextEncoder", "encoding"],
  ["TextDecoder", "encoding"],
]);

/** `name` is one a source imports, or the raw name another runtime uses. */
function pieceOf(name: string): string {
  return PIECES.get(name.replace("__ntsc_util_", "")) ?? "inspect";
}

/** What the sources import of native:util. A module object whose members are all named brings only those. */
function piecesOfUtil(sources: readonly ts.SourceFile[], membersOf: MembersOf): Set<string> {
  const pieces = new Set<string>();
  for (const source of sources) {
    for (const stmt of source.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier) || stmt.moduleSpecifier.text !== "native:util" ||
        stmt.importClause?.isTypeOnly) continue;
      if (stmt.importClause?.name) for (const name of membersOf(stmt.importClause.name) ?? ["default"]) pieces.add(pieceOf(name));
      const named = stmt.importClause?.namedBindings;
      if (named === undefined) continue;
      if (ts.isNamespaceImport(named)) for (const name of membersOf(named.name) ?? ["inspect", ...PIECES.keys()]) pieces.add(pieceOf(name));
      else for (const entry of named.elements) if (!entry.isTypeOnly) pieces.add(pieceOf(entry.propertyName?.text ?? entry.name.text));
    }
  }
  return pieces;
}

export const nativeUtilFeature: FeatureModule<UtilBindings, NativeUtilRuntimeCapabilities> = {
  id: "native:util",
  collectBindings(program: ts.Program, membersOf: MembersOf): UtilBindings {
    const checker = program.getTypeChecker();
    const sources = program.getSourceFiles().filter((source) => !source.isDeclarationFile);
    return {
      pieces: piecesOfUtil(sources, membersOf),
      usesEncoding: sources.some((source) => sourceUsesEncoding(source, checker)),
    };
  },
  collectRuntimeCapabilities(params): void {
    const wanted = params.manifest.nativeUtil.pieces;
    for (const piece of params.bindings.pieces) if (!wanted.includes(piece)) wanted.push(piece);
    if (params.bindings.usesEncoding && !wanted.includes("encoding")) wanted.push("encoding");
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    const wanted = params.manifest.nativeUtil.pieces;
    for (const name of params.importedNames) if (!wanted.includes(pieceOf(name))) wanted.push(pieceOf(name));
  },
  runtimeCapabilitiesFromManifest(params): NativeUtilRuntimeCapabilities {
    return params.manifest.nativeUtil;
  },
  runtimeModules(params) {
    const pieces = new Set([...params.capabilities.pieces, ...params.bindings.pieces]);
    if (params.bindings.usesEncoding) pieces.add("encoding");
    return [...pieces].sort().map((piece) => ({ entryPath: resolve(import.meta.dir, `runtime/${piece}.ts`) }));
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(): void {},
};
