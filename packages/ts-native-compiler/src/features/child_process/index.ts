/**
 * native:child_process feature orchestrator.
 *
 * Weaves `runtime/index.ts` (spawn/exec/execFile, spawnSync/execSync/
 * execFileSync, ChildProcess) when a source imports native:child_process; the
 * system calls come from `runtime/cp-os.<platform>.ts`. The default export is a
 * plain object of the functions and the class; the named exports are the same.
 */
import ts from "typescript";
import { resolve } from "path";
import type { NativeChildProcessRuntimeCapabilities } from "../../runtime/capability-types.ts";
import type { FeatureModule } from "../contracts.ts";

interface ChildProcessBindings {
  imported: boolean;
}

function sourceImportsChildProcess(source: ts.SourceFile): boolean {
  return source.statements.some((stmt) =>
    ts.isImportDeclaration(stmt) &&
    ts.isStringLiteral(stmt.moduleSpecifier) &&
    stmt.moduleSpecifier.text === "native:child_process" &&
    !stmt.importClause?.isTypeOnly);
}

export const nativeChildProcessFeature: FeatureModule<ChildProcessBindings, NativeChildProcessRuntimeCapabilities> = {
  id: "native:child_process",
  collectBindings(program: ts.Program): ChildProcessBindings {
    return {
      imported: program.getSourceFiles().some((source) => !source.isDeclarationFile && sourceImportsChildProcess(source)),
    };
  },
  collectRuntimeCapabilities(params): void {
    if (params.bindings.imported) params.manifest.nativeChildProcess.used = true;
  },
  collectRuntimeCapabilitiesFromRuntimeImports(params): void {
    if (params.importedNames.size > 0) params.manifest.nativeChildProcess.used = true;
  },
  runtimeCapabilitiesFromManifest(params): NativeChildProcessRuntimeCapabilities {
    return params.manifest.nativeChildProcess;
  },
  validatePrerequisites(params): string[] {
    // The pipes to the child are sockets of a kind Windows does not have, and there is no cp-os.windows.ts (KNOWN_ISSUES §530).
    if (params.platform !== "windows" || !params.bindings.imported) return [];
    return ["native:child_process: ainda não existe no Windows (documentation/reference/KNOWN_ISSUES.md §530)"];
  },
  runtimeModules(params) {
    if (!params.capabilities.used) return [];
    return [{ entryPath: resolve(import.meta.dir, "runtime/index.ts") }];
  },
  transformStatements(params) {
    return params.statements;
  },
  extendSkipNames(): void {},
};
