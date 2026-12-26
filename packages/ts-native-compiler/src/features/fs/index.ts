/**
 * native:fs feature orchestrator.
 *
 * Weaves `runtime/index.ts` (synchronous calls, callback forms, ReadStream and
 * WriteStream) when a source imports native:fs; the system calls come from
 * `runtime/fs-os.<platform>.ts`. The default export is a plain object of the
 * functions and classes; the named exports are the same values.
 */
import ts from "typescript";
import { resolve } from "path";
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import type { NativeFsRuntimeCapabilities } from "../../runtime/capability-types.ts";
import { isNativeModuleType } from "../../optimizer/native-typed-receiver.ts";
import type { FeatureModule } from "../contracts.ts";

interface FsBindings {
  imported: boolean;
  /** A source reads Stats.atime/mtime/ctime/birthtime (runtime/stats-dates.ts). */
  usesStatsDates: boolean;
}

const STATS_DATES = new Set(["atime", "mtime", "ctime", "birthtime"]);
const DATE_HOOK = "__ntsc_fs_hook_date";
const DATE_IMPL = "__ntsc_fs_stats_date";

function sourceImportsFs(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:fs" &&
    !stmt.importClause?.isTypeOnly);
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

/** The weak hook gets a body only when the date runtime was woven. */
function fillWeakHooks(statements: TopLevelStmt[]): TopLevelStmt[] {
  if (!statements.some((stmt) => stmt.kind === "function" && stmt.name === DATE_IMPL)) return statements;
  return statements.map((stmt) => {
    if (stmt.kind !== "function" || stmt.name !== DATE_HOOK) return stmt;
    const args: IRNode[] = stmt.params.map((name) => ({ kind: "Identifier", name }));
    return { ...stmt, body: [{ kind: "return", value: { kind: "Call", callee: { kind: "Identifier", name: DATE_IMPL }, args } }] };
  });
}

export const nativeFsFeature: FeatureModule<FsBindings, NativeFsRuntimeCapabilities> = {
  id: "native:fs",
  collectBindings(program: ts.Program): FsBindings {
    const checker = program.getTypeChecker();
    const sources = program.getSourceFiles().filter((source) => !source.isDeclarationFile);
    return {
      imported: sources.some(sourceImportsFs),
      usesStatsDates: sources.some((source) => sourceReadsStatsDates(source, checker)),
    };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeFs.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeFs.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeFsRuntimeCapabilities {
    return params.manifest.nativeFs;
  },
  runtimeModules(params) {
    if (!params.capabilities.used) return [];
    const modules = [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
    if (params.bindings.usesStatsDates) modules.push({ entryPath: resolve(import.meta.dir, "runtime/stats-dates.ts") });
    return modules;
  },
  transformStatements(params) {
    return fillWeakHooks(params.statements);
  },
  extendSkipNames(): void {},
};
