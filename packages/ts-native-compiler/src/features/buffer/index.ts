/**
 * native:buffer feature orchestrator.
 *
 * Buffer, StringDecoder and the constants are `runtime/index.ts`; each of the other names has its own file (PIECES), so a program that
 * only calls `atob` does not carry Buffer.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeBufferRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";

interface BufferBindings {
  /** The files of `runtime/` that the imports of the sources need. */
  pieces: Set<string>;
}

/** The file of `runtime/` that has each name; `index.ts` has the rest. */
const PIECES = new Map([
  ["atob", "base64"],
  ["btoa", "base64"],
  ["isAscii", "check"],
  ["isUtf8", "check"],
  ["transcode", "transcode"],
  ["Blob", "blob"],
  ["File", "blob"],
]);

/** What the sources import of native:buffer. A default or a namespace brings only what it always did: `index.ts`. */
function piecesOfBuffer(sources: readonly ts.SourceFile[]): Set<string> {
  const pieces = new Set<string>();
  for (const source of sources) {
    for (const stmt of source.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier) || stmt.moduleSpecifier.text !== "native:buffer") continue;
      const named = stmt.importClause?.namedBindings;
      if (named === undefined || !ts.isNamedImports(named)) pieces.add("index");
      else for (const entry of named.elements) pieces.add(PIECES.get(entry.propertyName?.text ?? entry.name.text) ?? "index");
    }
  }
  return pieces;
}

export const nativeBufferFeature: FeatureModule<BufferBindings, NativeBufferRuntimeCapabilities> = {
  id: "native:buffer",
  collectBindings(program: ts.Program): BufferBindings {
    return { pieces: piecesOfBuffer(program.getSourceFiles().filter((source) => !source.isDeclarationFile)) };
  },
  collectRuntimeCapabilities(params): void {
    params.manifest.nativeBuffer.pieces = [...params.bindings.pieces].sort();
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    const wanted = params.manifest.nativeBuffer.pieces;
    for (const name of params.importedNames) {
      const piece = PIECES.get(name) ?? "index";
      if (!wanted.includes(piece)) wanted.push(piece);
    }
  },
  runtimeCapabilitiesFromManifest(params) {
    return params.manifest.nativeBuffer;
  },
  runtimeModules(params) {
    const pieces = new Set([...params.capabilities.pieces, ...params.bindings.pieces]);
    return [...pieces].sort().map((piece) => ({ entryPath: resolve(import.meta.dir, `runtime/${piece}.ts`) }));
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(): void {},
};
