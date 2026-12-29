/**
 * native:fs feature orchestrator.
 *
 * Weaves `runtime/index.ts` (synchronous calls and callback forms) when a source
 * imports native:fs; the system calls come from `runtime/fs-os.<platform>.ts`.
 * The streams, which bring native:stream, the default object, which refers to
 * every name, and each API of PIECES have entries of their own: a program that
 * does not import them does not carry them.
 */
import ts from "typescript";
import { resolve } from "path";
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import type { NativeFsRuntimeCapabilities } from "../../runtime/capability-types.ts";
import { isNativeModuleType } from "../../optimizer/native-typed-receiver.ts";
import type { FeatureModule } from "../contracts.ts";

interface FsBindings {
  used: NativeFsRuntimeCapabilities;
  /** A source reads Stats.atime/mtime/ctime/birthtime (runtime/stats-dates.ts). */
  usesStatsDates: boolean;
  /** A source says `readFile` (runtime/read-file.ts). */
  usesReadFile: boolean;
}

const STATS_DATES = new Set(["atime", "mtime", "ctime", "birthtime"]);
/** An empty function of runtime/index.ts, and the function of another file that takes its place when it is woven. */
const HOOKS = new Map([["__ntsc_fs_hook_date", "__ntsc_fs_stats_date"], ["__ntsc_fs_hook_read_file", "__ntsc_fs_read_file"]]);

/** The names that have a file of their own in `runtime/`; index.ts has the others, and streams.ts the streams. */
const PIECES = new Map([
  ["constants", "constants"],
  ["access", "access"],
  ["accessSync", "access"],
  ["copyFile", "copy-file"],
  ["copyFileSync", "copy-file"],
  ["cp", "cp"],
  ["cpSync", "cp"],
  ["read", "descriptors"],
  ["write", "descriptors"],
  ["fsync", "descriptors"],
  ["ftruncate", "descriptors"],
  ["truncate", "descriptors"],
  ["exists", "exists"],
  ["link", "links"],
  ["linkSync", "links"],
  ["readlink", "links"],
  ["readlinkSync", "links"],
  ["realpath", "links"],
  ["realpathSync", "links"],
  ["symlink", "links"],
  ["symlinkSync", "links"],
  ["mkdtemp", "mkdtemp"],
  ["mkdtempSync", "mkdtemp"],
  ["Dir", "opendir"],
  ["opendir", "opendir"],
  ["opendirSync", "opendir"],
  ["readv", "vectors"],
  ["readvSync", "vectors"],
  ["writev", "vectors"],
  ["writevSync", "vectors"],
]);

const STREAMS = new Set(["ReadStream", "WriteStream", "createReadStream", "createWriteStream"]);

/** `name` is one a source imports, "default", or the raw name another runtime uses. */
function markUsed(used: NativeFsRuntimeCapabilities, name: string): void {
  used.used = true;
  if (name === "default") used.defaultObject = true;
  const short = name.replace("__ntsc_fs_", ""), piece = PIECES.get(short);
  if (STREAMS.has(short)) used.streams = true;
  if (piece !== undefined) addPiece(used, piece);
}

function addPiece(used: NativeFsRuntimeCapabilities, piece: string): void {
  if (!used.pieces.includes(piece)) used.pieces.push(piece);
}

/** Every name, when a namespace or the default object may be asked for any of them. */
function markAll(used: NativeFsRuntimeCapabilities): void {
  used.streams = true;
  markUsed(used, "default");
  for (const piece of PIECES.values()) addPiece(used, piece);
}

/** The members `source` reads from the module object `local`; undefined when it goes whole to somewhere else. */
function membersRead(source: ts.SourceFile, local: string): string[] | undefined {
  const names: string[] = [];
  /** Whether everything under `node` that says `local` names a member. */
  const visit = (node: ts.Node): boolean => {
    if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return true;
    if (!ts.isIdentifier(node) || node.text !== local) return !(ts.forEachChild(node, (child) => !visit(child) || undefined) ?? false);
    const parent = node.parent;
    if (ts.isPropertyAccessExpression(parent)) {
      if (parent.expression === node) names.push(parent.name.text);
      return true;
    }
    if (ts.isElementAccessExpression(parent) && parent.expression === node && ts.isStringLiteralLike(parent.argumentExpression)) {
      names.push(parent.argumentExpression.text);
      return true;
    }
    if (ts.isVariableDeclaration(parent) && parent.initializer === node && ts.isObjectBindingPattern(parent.name)) {
      for (const entry of parent.name.elements) names.push((entry.propertyName ?? entry.name).getText(source));
      return parent.name.elements.every((entry) => entry.dotDotDotToken === undefined);
    }
    // The name of a member or of a key is not the object.
    return (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent) || ts.isPropertySignature(parent) || ts.isMethodDeclaration(parent)) && parent.name === node;
  };
  return visit(source) ? names : undefined;
}

/** What the sources import of native:fs. A namespace whose members are all named brings only those. */
function importsOfFs(sources: readonly ts.SourceFile[]): NativeFsRuntimeCapabilities {
  const used: NativeFsRuntimeCapabilities = { used: false, streams: false, defaultObject: false, pieces: [] };
  for (const source of sources) {
    for (const stmt of source.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier) || stmt.moduleSpecifier.text !== "native:fs" ||
        stmt.importClause?.isTypeOnly) continue;
      used.used = true;
      if (stmt.importClause?.name) {
        markUsed(used, "default");
        const members = membersRead(source, stmt.importClause.name.text);
        if (members === undefined || members.some((name) => name !== "constants" && PIECES.has(name))) addPiece(used, "default-all");
      }
      const named = stmt.importClause?.namedBindings;
      if (named === undefined) continue;
      if (ts.isNamespaceImport(named)) {
        const members = membersRead(source, named.name.text);
        if (members === undefined) markAll(used);
        else for (const name of members) markUsed(used, name);
      } else for (const entry of named.elements) if (!entry.isTypeOnly) markUsed(used, entry.propertyName?.text ?? entry.name.text);
    }
  }
  return used;
}

/** A read of a date property on a value of native:fs's Stats (a.mtime, a["mtime"], { mtime } = a). */
function sourceReadsStatsDates(source: ts.SourceFile, checker: ts.TypeChecker): boolean {
  const isStats = (node: ts.Node): boolean => isNativeModuleType(checker.getTypeAtLocation(node), ["Stats"], "native:fs");
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isPropertyAccessExpression(node) && STATS_DATES.has(node.name.text) && isStats(node.expression)) {
      found = true;
      return;
    }
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) &&
      STATS_DATES.has(node.argumentExpression.text) && isStats(node.expression)) {
      found = true;
      return;
    }
    if (ts.isObjectBindingPattern(node) && ts.isVariableDeclaration(node.parent) && node.parent.initializer !== undefined &&
      isStats(node.parent.initializer) &&
      node.elements.some((element) => STATS_DATES.has((element.propertyName ?? element.name).getText(source)))) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** `readFile` as an import, a member (`fs.readFile`, `fs["readFile"]`) or a name taken from the module. */
function sourceSaysReadFile(node: ts.Node): boolean {
  if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && node.text === "readFile") return true;
  return ts.forEachChild(node, sourceSaysReadFile) ?? false;
}

/** A weak hook gets a body only when the file that has it was woven. */
function fillWeakHooks(statements: TopLevelStmt[]): TopLevelStmt[] {
  const functions = new Set(statements.map((stmt) => stmt.kind === "function" ? stmt.name : ""));
  return statements.map((stmt) => {
    const target = stmt.kind === "function" ? HOOKS.get(stmt.name) : undefined;
    if (stmt.kind !== "function" || target === undefined || !functions.has(target)) return stmt;
    const args: IRNode[] = stmt.params.map((name) => ({ kind: "Identifier", name }));
    return { ...stmt, body: [{ kind: "return", value: { kind: "Call", callee: { kind: "Identifier", name: target }, args } }] };
  });
}

export const nativeFsFeature: FeatureModule<FsBindings, NativeFsRuntimeCapabilities> = {
  id: "native:fs",
  collectBindings(program: ts.Program): FsBindings {
    const checker = program.getTypeChecker();
    const sources = program.getSourceFiles().filter((source) => !source.isDeclarationFile);
    const used = importsOfFs(sources);
    return {
      used,
      usesStatsDates: sources.some((source) => sourceReadsStatsDates(source, checker)),
      usesReadFile: used.used && sources.some(sourceSaysReadFile),
    };
  },
  collectRuntimeCapabilities(params): void {
    const { used } = params.bindings, { nativeFs } = params.manifest;
    if (used.used) nativeFs.used = true;
    if (used.streams) nativeFs.streams = true;
    if (used.defaultObject) nativeFs.defaultObject = true;
    for (const piece of used.pieces) addPiece(nativeFs, piece);
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    for (const name of params.importedNames) markUsed(params.manifest.nativeFs, name);
  },
  runtimeCapabilitiesFromManifest(params): NativeFsRuntimeCapabilities {
    return params.manifest.nativeFs;
  },
  runtimeModules(params) {
    if (!params.capabilities.used) return [];
    const modules = [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
    if (params.capabilities.streams) modules.push({ entryPath: resolve(import.meta.dir, "runtime/streams.ts") });
    for (const piece of [...params.capabilities.pieces].sort()) modules.push({ entryPath: resolve(import.meta.dir, `runtime/${piece}.ts`) });
    // default-all.ts exports the same name with more in it.
    if (params.capabilities.defaultObject && !params.capabilities.pieces.includes("default-all")) modules.push({ entryPath: resolve(import.meta.dir, "runtime/default.ts") });
    if (params.bindings.usesStatsDates) modules.push({ entryPath: resolve(import.meta.dir, "runtime/stats-dates.ts") });
    if (params.bindings.usesReadFile) modules.push({ entryPath: resolve(import.meta.dir, "runtime/read-file.ts") });
    return modules;
  },
  transformStatements(params) {
    return fillWeakHooks(params.statements);
  },
  extendSkipNames(): void {},
};
