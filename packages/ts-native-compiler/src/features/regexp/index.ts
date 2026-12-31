/**
 * RegExp feature orchestrator: weaves the regexp runtime (`runtime/index.ts`)
 * when a source of the program or of a woven runtime has a regex literal or
 * names the `RegExp` global. The lowering turns literals and `RegExp` into the
 * runtime's class and the string methods with a RegExp argument into its
 * functions.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeRegExpRuntimeCapabilities } from "../../runtime/capability-types.ts";
import { typeIsString } from "../../parser/string-iterable.ts";
import type { FeatureModule } from "../contracts.ts";
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { GROUPS, matchReader, matchReaderAt, memberOf } from "./match-members.ts";
import { sourceUsesProperties } from "./properties.ts";

interface RegExpBindings {
  used: boolean;
  properties: boolean;
  groups: boolean;
}

/** What reads a match in the runtime, and what reads it where matches keep their groups (`runtime/groups.ts`). */
const READERS_WITH_GROUPS = new Map([["__ntsc_regexp_match_indices", "__ntsc_re_groups_indices"], ["__ntsc_regexp_match_index", "__ntsc_re_groups_index"]]);
const KEEP_GROUPS = "__ntsc_re_keep_groups";
const isKeepingGroups = (stmt: TopLevelStmt): boolean => stmt.kind === "expr" && stmt.ir.kind === "Call" && stmt.ir.callee.kind === "Identifier" && stmt.ir.callee.name === KEEP_GROUPS;
const nameNode = (name: string): IRNode => ({ kind: "Identifier", name });

function readWithGroups(statements: TopLevelStmt[]): TopLevelStmt[] {
  return statements.map((stmt) => {
    if (stmt.kind !== "function") return stmt;
    const reader = READERS_WITH_GROUPS.get(stmt.name);
    if (reader !== undefined) return { ...stmt, body: [{ kind: "return", value: { kind: "Call", callee: nameNode(reader), args: stmt.params.map(nameNode) } }] };
    if (!stmt.body.some(isKeepingGroups)) return stmt;
    return { ...stmt, body: stmt.body.map((one) => one.kind === "expr" && one.ir.kind === "Call" && isKeepingGroups(one) ? { ...one, ir: { ...one.ir, callee: nameNode("__ntsc_re_groups_keep") } } : one) };
  });
}

/** Without a reader of groups, a match does not keep them: the call leaves the runtime. */
function withoutGroups(statements: TopLevelStmt[]): TopLevelStmt[] {
  return statements.map((stmt) => stmt.kind === "function" && stmt.body.some(isKeepingGroups) ? { ...stmt, body: stmt.body.filter((one) => !isKeepingGroups(one)) } : stmt);
}

/** Whether a source reads the groups of a match. */
function sourceReadsGroups(source: ts.SourceFile, checker: ts.TypeChecker): boolean {
  if (!/\bgroups\b/.test(source.text)) return false;
  const visit = (node: ts.Node): boolean => readsOfMatch(node, checker, GROUPS) || (ts.forEachChild(node, (child) => visit(child) ? true : undefined) ?? false);
  return visit(source);
}

/** `m.index`, `m["index"]`, `const { index } = m`: a source may read them of a match that another made. With ONLY, no other name. */
function readsOfMatch(node: ts.Node, checker: ts.TypeChecker, only?: string): boolean {
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) return matchReaderAt(node, checker, only) !== null;
  if (!ts.isBindingElement(node) || !ts.isObjectBindingPattern(node.parent)) return false;
  const key = node.propertyName ?? node.name;
  return ts.isIdentifier(key) && (only === undefined || key.text === only) && matchReader(memberOf(node.parent, key.text, checker)) !== null;
}

/** A regex literal, a value-position `RegExp` of the standard library, or `index`/`indices` of a match. */
export function sourceUsesRegExp(source: ts.SourceFile, checker: ts.TypeChecker | undefined): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
      found = true;
      return;
    }
    if (checker !== undefined && readsOfMatch(node, checker)) {
      found = true;
      return;
    }
    if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
    if (ts.isIdentifier(node) && node.text === "RegExp") {
      const declaration = checker?.getSymbolAtLocation(node)?.declarations?.[0];
      if (declaration === undefined || declaration.getSourceFile().hasNoDefaultLib) {
        found = true;
        return;
      }
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const name = node.expression.name.text;
      // s.match/matchAll/search build a RegExp from a string pattern too.
      if ((name === "match" || name === "matchAll" || name === "search") && checker !== undefined &&
        typeIsString(checker.getTypeAtLocation(node.expression.expression))) {
        found = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

export const nativeRegExpFeature: FeatureModule<RegExpBindings, NativeRegExpRuntimeCapabilities> = {
  id: "native:regexp",
  collectBindings(program: ts.Program): RegExpBindings {
    const checker = program.getTypeChecker();
    const sources = program.getSourceFiles().filter((source) => !source.isDeclarationFile && sourceUsesRegExp(source, checker));
    return { used: sources.length > 0, properties: sources.some((source) => sourceUsesProperties(source, checker)), groups: sources.some((source) => sourceReadsGroups(source, checker)) };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.used) params.manifest.nativeRegExp.used = true;
    if (params.bindings.properties) params.manifest.nativeRegExp.properties = true;
    if (params.bindings.groups) params.manifest.nativeRegExp.groups = true;
  },
  collectRuntimeCapabilitiesFromRuntimeSources(params): void {
    for (const source of params.orderedSources) {
      if (source.fileName.includes("/features/regexp/")) continue;
      const checker = params.checkerByFile.get(source.fileName);
      if (!sourceUsesRegExp(source, checker)) continue;
      params.manifest.nativeRegExp.used = true;
      if (sourceUsesProperties(source, checker)) params.manifest.nativeRegExp.properties = true;
    }
  },
  runtimeCapabilitiesFromManifest(params): NativeRegExpRuntimeCapabilities {
    return params.manifest.nativeRegExp;
  },
  runtimeModules(params) {
    if (!params.capabilities.used) return [];
    const modules = [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
    if (params.capabilities.properties) modules.push({ entryPath: resolve(import.meta.dir, "runtime/properties.ts") });
    if (params.capabilities.groups) modules.push({ entryPath: resolve(import.meta.dir, "runtime/groups.ts") });
    return modules;
  },
  transformStatements(params) {
    // The runtime only declares it.
    const statements = params.statements.filter((stmt) => stmt.kind !== "function" || stmt.name !== KEEP_GROUPS);
    return params.bindings.groups ? readWithGroups(statements) : withoutGroups(statements);
  },
  extendSkipNames(): void {},
};
