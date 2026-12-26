/**
 * native:assert feature orchestrator.
 *
 * Weaves Node's `assert` (`runtime/index.ts`) when a source imports
 * native:assert. The default export is `assert.ok`; `assert.member(...)` and
 * `assert.strict.member(...)` of the default import (or of the `strict` named
 * import) become calls of the runtime functions — the receiver is compile-time
 * only, like the other native singletons.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeAssertRuntimeCapabilities } from "../../runtime/capability-types.ts";
import { resolveNativeSingletonPass } from "../../optimizer/resolve-singleton-pass.ts";
import type { FeatureModule } from "../contracts.ts";

interface AssertBindings {
  imported: boolean;
}

const MEMBERS = [
  "ok", "equal", "notEqual", "strictEqual", "notStrictEqual", "deepEqual", "notDeepEqual",
  "deepStrictEqual", "notDeepStrictEqual", "throws", "doesNotThrow", "rejects", "doesNotReject",
  "ifError", "fail", "match", "doesNotMatch",
] as const;

// assert.strict is the strict assertion mode: the loose comparisons become strict.
const STRICT_ALIASES: Readonly<Record<string, string>> = {
  equal: "strictEqual",
  notEqual: "notStrictEqual",
  deepEqual: "deepStrictEqual",
  notDeepEqual: "notDeepStrictEqual",
};

function runtimeName(member: string): string {
  return `__ntsc_assert_${member}`;
}

function strictMember(member: string): string {
  return runtimeName(STRICT_ALIASES[member] ?? member);
}

/** Paths from the default import: `ok`, `strict`, `strict.equal`, `AssertionError`… */
function defaultImportTable(): Record<string, string> {
  const table: Record<string, string> = {};
  for (const member of MEMBERS) {
    table[member] = runtimeName(member);
    table[`strict.${member}`] = strictMember(member);
  }
  table.strict = runtimeName("ok");
  table.AssertionError = runtimeName("AssertionError");
  table["strict.AssertionError"] = runtimeName("AssertionError");
  return table;
}

/** Paths from `import { strict } from "native:assert"`. */
function strictImportTable(): Record<string, string> {
  const table: Record<string, string> = {};
  for (const member of MEMBERS) table[member] = strictMember(member);
  table.AssertionError = runtimeName("AssertionError");
  return table;
}

function sourceImportsAssert(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:assert" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativeAssertFeature: FeatureModule<AssertBindings, NativeAssertRuntimeCapabilities> = {
  id: "native:assert",
  collectBindings(program: ts.Program): AssertBindings {
    return {
      imported: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceImportsAssert(source)),
    };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeAssert.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeAssertRuntimeCapabilities {
    return params.manifest.nativeAssert;
  },
  runtimeModules(params) {
    if (!params.capabilities.used) return [];
    return [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
  },
  transformStatements(params) {
    if (params.runtimeModules.length === 0) return params.statements;
    const fromDefault = defaultImportTable();
    const fromStrict = strictImportTable();
    const statements = resolveNativeSingletonPass({
      statements: params.statements,
      checker: params.checker,
      checkerByFile: params.checkerByFile,
      orderedSources: params.orderedSources,
      moduleName: "native:assert",
      bindingName: "default",
      methods: fromDefault,
      values: fromDefault,
    });
    return resolveNativeSingletonPass({
      statements,
      checker: params.checker,
      checkerByFile: params.checkerByFile,
      orderedSources: params.orderedSources,
      moduleName: "native:assert",
      bindingName: "strict",
      methods: fromStrict,
      values: fromStrict,
    });
  },
  extendSkipNames(): void {},
};
