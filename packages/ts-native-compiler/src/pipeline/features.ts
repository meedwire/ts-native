/**
 * Feature pipeline helpers: states, prerequisites, runtime modules and transforms.
 */
import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { parseGeneratedSource } from "../ir/source-node.ts";
import ts from "typescript";
import type { TopLevelStmt } from "../ir/nodes.ts";
import type { LoweringContext } from "../parser/lower.ts";
import type { RuntimeCapabilityManifest } from "../runtime/capability-types.ts";
import { prepareModulesP1 } from "../runtime/module-p1.ts";
import { createNativeTsCompilerOptions, platformModuleSuffixes } from "./compiler-options.ts";
import { withSharedLibSourceFiles } from "./lib-source-cache.ts";
import {
  nativeLinkArguments,
  type NativeLinkBindings,
} from "../features/link/index.ts";
import {
  nativeFfiRuntimeLibraryImports,
  nativeFfiSystemLibraryImports,
  type NativeFfiBindings,
} from "../features/ffi/index.ts";
import type {
  FeatureDescriptor,
  FeatureRuntimeModuleSpec,
  FeatureState,
  PreparedFeatureRuntimeModule,
} from "../features/contracts.ts";
import { wholeModuleObjects, type MembersOf } from "../features/module-members.ts";
import type { Count } from "../progress.ts";

interface RuntimeModulesHost {
  compilerOptions: ts.CompilerOptions;
  host: ts.CompilerHost;
}

/**
 * Host dos Programs de runtime de UMA compilação. Cada Program refazia as mesmas
 * consultas ao disco ao resolver os imports (statSync em ~1/4 do createProgram);
 * durante a compilação o disco não muda, então a resposta é guardada. O texto
 * também, mas cada Program continua parseando o seu SourceFile.
 */
function createRuntimeModulesHost(platform: string | undefined, live: boolean): RuntimeModulesHost {
  // Runtime modules resolve platform files (`x.macos.ts`) like the program does; `x.live.ts` is of a program that is changed while it runs.
  const compilerOptions = createNativeTsCompilerOptions({
    moduleSuffixes: platformModuleSuffixes(platform, live ? ["live"] : []),
  });
  // One Program per feature runtime: share the parsed `lib.*.d.ts` instead of reparsing them each time.
  const host = withSharedLibSourceFiles(ts.createCompilerHost(compilerOptions), compilerOptions);
  const remember = <T>(query: (path: string) => T): ((path: string) => T) => {
    const answers = new Map<string, T>();
    return (path) => {
      if (answers.has(path)) return answers.get(path) as T;
      const answer = query(path);
      answers.set(path, answer);
      return answer;
    };
  };
  host.fileExists = remember(host.fileExists.bind(host));
  host.readFile = remember(host.readFile.bind(host));
  if (host.directoryExists) host.directoryExists = remember(host.directoryExists.bind(host));
  if (host.realpath) host.realpath = remember(host.realpath.bind(host));
  return { compilerOptions, host };
}

/**
 * `byteLength`, `byteSlice` and the rest of the byte view of a string: without their declaration a runtime reads them
 * as `any`, and `.byteLength` of what `byteSlice` returned would be the (absent) property of an untyped value.
 */
export const STRING_BYTES_TYPES = realpathSync(createRequire(import.meta.url).resolve("@meedwire/ts-native-types/string-bytes.d.ts"));

function createRuntimeModulesProgram(
  entryPaths: readonly string[],
  runtime: RuntimeModulesHost,
): ts.Program {
  return ts.createProgram([...entryPaths, STRING_BYTES_TYPES], runtime.compilerOptions, runtime.host);
}

function snapshotManifest(manifest: RuntimeCapabilityManifest): string {
  return JSON.stringify(manifest);
}

function flattenRuntimeSources(
  runtimeModules: readonly PreparedFeatureRuntimeModule[],
): ts.SourceFile[] {
  const seen = new Set<string>();
  const sources: ts.SourceFile[] = [];
  for (const runtimeModule of runtimeModules) {
    for (const sourceFile of runtimeModule.orderedSources) {
      if (seen.has(sourceFile.fileName)) continue;
      seen.add(sourceFile.fileName);
      sources.push(sourceFile);
    }
  }
  return sources;
}

function sortFeatureStatesByDependencies(featureStates: readonly FeatureState[]): FeatureState[] {
  const byId = new Map(featureStates.map((state) => [state.feature.id, state] as const));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: FeatureState[] = [];

  const visit = (state: FeatureState, stack: string[]): void => {
    const featureId = state.feature.id;
    if (visited.has(featureId)) return;
    if (visiting.has(featureId)) {
      const cycle = [...stack, featureId].join(" -> ");
      throw new Error(
        `[compile] [feature] ciclo de dependência de feature não suportado: ${cycle}`,
      );
    }
    visiting.add(featureId);
    const dependencyIds = [...state.descriptor.requiresFeatures];
    for (const dependencyId of dependencyIds) {
      const dependency = byId.get(dependencyId);
      if (!dependency) continue;
      visit(dependency, [...stack, featureId]);
    }
    visiting.delete(featureId);
    visited.add(featureId);
    ordered.push(state);
  };

  for (const state of featureStates) {
    if (!visited.has(state.feature.id)) visit(state, []);
  }
  return ordered;
}

function exportsTaken(exportMap: Map<string, string>, members: ReadonlySet<string> | undefined): Map<string, string> {
  return members === undefined ? exportMap : new Map([...exportMap].filter(([name]) => members.has(name)));
}

function nativeNamespaceLiteral(exportMap: Map<string, string>): string {
  const entries = [...exportMap.entries()].sort(([a], [b]) => a.localeCompare(b));
  const props = entries.map(([exported, runtime]) => {
    const key = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(exported) ? exported : JSON.stringify(exported);
    return `${key}: ${runtime}`;
  });
  return `{ ${props.join(", ")} }`;
}

function buildNativeImportAliasPrelude(
  sourceFile: ts.SourceFile,
  exportMapsByFeatureId?: Map<string, Map<string, string>>,
  bindingAliasTargetsByFeatureId?: Map<string, Map<string, string>>,
  loweredBySymbolByFeatureId?: Map<string, ReadonlySet<string>>,
  renamedDeclarations?: ReadonlyMap<ts.Node, string>,
  membersOf: MembersOf = wholeModuleObjects,
): string {
  const lines: string[] = [];
  const seen = new Set<string>();
  const push = (line: string): void => {
    if (seen.has(line)) return;
    seen.add(line);
    lines.push(line);
  };
  for (const stmt of sourceFile.statements) {
    if (!ts.isImportDeclaration(stmt)) continue;
    const spec = stmt.moduleSpecifier;
    if (!ts.isStringLiteral(spec)) continue;
    const featureId = spec.text;
    if (!featureId.startsWith("native:")) continue;
    const clause = stmt.importClause;
    if (clause?.isTypeOnly) continue;
    const named = clause?.namedBindings;
    const exportMap = exportMapsByFeatureId?.get(featureId);
    // `import x from "native:m"` and `import * as x from "native:m"` bind the
    // module's runtime exports, like a user module's.
    const objects = [clause?.name, named && ts.isNamespaceImport(named) ? named.name : undefined];
    // An object that nobody reads is not made, and its module may not have been woven.
    if (objects.some((name) => name !== undefined && membersOf(name)?.size !== 0)) {
      if (!exportMap) {
        throw new Error(
          `[compile] [feature] imports nativos em runtime de feature suportam apenas named imports (${sourceFile.fileName})`,
        );
      }
      if (clause?.name) {
        const members = membersOf(clause.name), taken = members === undefined ? undefined : exportsTaken(exportMap, members);
        const runtimeName = taken !== undefined && taken.size === members?.size ? nativeNamespaceLiteral(taken) : exportMap.get("default");
        if (!runtimeName) {
          throw new Error(
            `[compile] [feature] ${featureId} não tem default export; use named imports (${sourceFile.fileName})`,
          );
        }
        const localName = renamedDeclarations?.get(clause.name) ?? clause.name.text;
        if (runtimeName !== localName) push(`const ${localName} = ${runtimeName};`);
      }
      if (named && ts.isNamespaceImport(named)) {
        push(`const ${renamedDeclarations?.get(named.name) ?? named.name.text} = ${nativeNamespaceLiteral(exportsTaken(exportMap, membersOf(named.name)))};`);
      }
    }
    if (!named || !ts.isNamedImports(named)) continue;
    for (const entry of named.elements) {
      if (entry.isTypeOnly) continue;
      const importedName = entry.propertyName?.text ?? entry.name.text;
      const localName = renamedDeclarations?.get(entry.name) ?? entry.name.text;
      if (featureId === "native:ts" && importedName !== localName) {
        push(
          `function ${localName}(a0, a1, a2, a3) { ` +
          `return ${importedName}(a0, a1, a2, a3); }`,
        );
        continue;
      }
      if (loweredBySymbolByFeatureId?.get(featureId)?.has(importedName)) continue;
      const bindingTarget = bindingAliasTargetsByFeatureId?.get(featureId)?.get(importedName) ?? null;
      if (bindingTarget && bindingTarget !== localName) {
        push(`const ${localName} = ${bindingTarget};`);
        continue;
      }
      // Names the runtime does not export are lowered by the feature itself.
      if (exportMap && !exportMap.has(importedName)) continue;
      const runtimeName = exportMap?.get(importedName) ?? importedName;
      if (runtimeName === localName) continue;
      push(`const ${localName} = ${runtimeName};`);
    }
  }
  return lines.join("\n");
}

function collectRuntimeNativeImports(
  sourceFiles: readonly ts.SourceFile[],
): Map<string, Set<string>> {
  const imports = new Map<string, Set<string>>();
  for (const sourceFile of sourceFiles) {
    for (const stmt of sourceFile.statements) {
      if (!ts.isImportDeclaration(stmt)) continue;
      const spec = stmt.moduleSpecifier;
      if (!ts.isStringLiteral(spec) || !spec.text.startsWith("native:")) continue;
      const clause = stmt.importClause;
      const named = clause?.namedBindings;
      if (clause?.name || (named && !ts.isNamedImports(named))) {
        throw new Error(
          `[compile] [feature] runtime de feature só suporta named imports nativos (${sourceFile.fileName})`,
        );
      }
      if (!named || !ts.isNamedImports(named)) {
        imports.set(spec.text, imports.get(spec.text) ?? new Set());
        continue;
      }
      const importedNames = imports.get(spec.text) ?? new Set<string>();
      for (const entry of named.elements) {
        if (entry.isTypeOnly) continue;
        importedNames.add(entry.propertyName?.text ?? entry.name.text);
      }
      imports.set(spec.text, importedNames);
    }
  }
  return imports;
}

function buildPreparedRuntimeModule(params: {
  specs: FeatureRuntimeModuleSpec[];
  descriptor: FeatureDescriptor;
  runtime: RuntimeModulesHost;
}): PreparedFeatureRuntimeModule[] {
  if (params.specs.length === 0) return [];
  const allowedEntries = new Set(
    params.descriptor.runtimeEntries.map((entry) => ts.sys.resolvePath(entry)),
  );
  const entryPaths = params.specs.map((spec) => ts.sys.resolvePath(spec.entryPath));
  for (const entryPath of entryPaths) {
    if (!allowedEntries.has(entryPath)) {
      throw new Error(
        `[compile] [feature] runtime entry fora do contrato de ${params.descriptor.featureId}: ${entryPath}`,
      );
    }
  }

  const program = createRuntimeModulesProgram(entryPaths, params.runtime);
  const prep = prepareModulesP1(program, entryPaths, true);
  const exportNames = new Map<string, string>();
  for (const entryPath of entryPaths) {
    const source = prep.orderedSources.find(
      (sourceFile) => ts.sys.resolvePath(sourceFile.fileName) === entryPath,
    );
    if (!source) continue;
    const exports = prep.exportMapByFile.get(source.fileName);
    if (!exports) continue;
    for (const [exportedName, runtimeName] of exports) {
      exportNames.set(exportedName, runtimeName);
    }
  }

  return [
    {
      entryPath: entryPaths[0]!,
      includeInTypedLayoutPass: params.specs.some(
        (spec) => spec.includeInTypedLayoutPass,
      ),
      orderedSources: prep.orderedSources,
      importAliasSourceByFile: prep.importAliasSourceByFile,
      exportNames,
      checker: program.getTypeChecker(),
      program,
      allSources: [...prep.orderedSources],
    },
  ];
}

export function collectFeatureExportNamesById(
  featureStates: readonly FeatureState[],
): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  for (const state of featureStates) {
    const names = new Map<string, string>();
    for (const runtimeModule of state.runtimeModules) {
      for (const [name, runtimeName] of runtimeModule.exportNames) {
        names.set(name, runtimeName);
      }
    }
    out.set(state.feature.id, names);
  }
  return out;
}

function collectBindingAliasTargetsByFeatureId(
  featureStates: readonly FeatureState[],
): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  for (const state of featureStates) {
    if (state.feature.id === "native:console") {
      const consoleName =
        (state.bindings as { consoleName?: string | null }).consoleName ?? null;
      if (!consoleName) continue;
      out.set(state.feature.id, new Map([["console", consoleName]]));
      continue;
    }
    if (state.feature.id === "native:objects") {
      const getObjectName =
        (state.bindings as { getObjectName?: string | null }).getObjectName ?? null;
      if (!getObjectName) continue;
      out.set(state.feature.id, new Map([["getObject", getObjectName]]));
      continue;
    }
  }
  return out;
}

export function createFeatureStates(params: {
  program: ts.Program;
  descriptors: readonly FeatureDescriptor[];
  membersOf: MembersOf;
}): FeatureState[] {
  return params.descriptors.map((descriptor) => ({
    descriptor,
    feature: descriptor.feature,
    bindings: descriptor.feature.collectBindings(params.program, params.membersOf),
    runtimeModules: [],
  }));
}

export function requireFeatureState<TBindings>(
  states: FeatureState[],
  featureId: string,
): FeatureState<TBindings> {
  const state = states.find((entry) => entry.feature.id === featureId);
  if (!state) {
    throw new Error(`[compile] feature registry missing required module: ${featureId}`);
  }
  return state as FeatureState<TBindings>;
}

export function validateFeaturePrerequisites(
  featureStates: FeatureState[],
  platform?: string,
): string[] {
  const errors: string[] = [];
  for (const state of featureStates) {
    const violations =
      state.feature.validatePrerequisites?.({
        bindings: state.bindings,
        featureStates,
        platform,
      }) ?? [];
    errors.push(...violations);
  }
  return errors;
}

export function prepareFeatureRuntimeModules(params: {
  featureStates: FeatureState[];
  manifest: RuntimeCapabilityManifest;
  platform?: string;
  /** The program is changed while it runs. */
  live: boolean;
}): void {
  const stateById = new Map(
    params.featureStates.map((state) => [state.feature.id, state] as const),
  );
  let previousSignature = "";
  // Cada iteração do ponto fixo recriava o Program de runtime de TODA feature, mesmo com
  // as mesmas entradas (66 Programs no test-http-outgoing-finish). Mesma especificação
  // que a da iteração anterior = o mesmo Program; nada altera o módulo preparado antes do
  // dedupe final.
  const builtBySpec = new Map<string, { key: string; modules: PreparedFeatureRuntimeModule[] }>();
  const runtime = createRuntimeModulesHost(params.platform, params.live);

  for (let iteration = 0; iteration < params.featureStates.length + 4; iteration++) {
    for (const state of params.featureStates) {
      const capabilities = state.feature.runtimeCapabilitiesFromManifest({
        manifest: params.manifest,
        bindings: state.bindings,
        featureStates: params.featureStates,
      });
      const specs = state.feature.runtimeModules({
        bindings: state.bindings,
        capabilities,
        featureStates: params.featureStates,
      });
      const key = JSON.stringify([
        specs.map((spec) => [spec.entryPath, spec.includeInTypedLayoutPass === true]),
        params.platform ?? "",
      ]);
      const built = builtBySpec.get(state.feature.id);
      if (built?.key === key) {
        state.runtimeModules = built.modules;
        continue;
      }
      state.runtimeModules = buildPreparedRuntimeModule({
        specs,
        descriptor: state.descriptor,
        runtime,
      });
      builtBySpec.set(state.feature.id, { key, modules: state.runtimeModules });
    }

    // Runtime source can require another primitive feature without importing
    // its facade (for example a proven string member in a buffer constructor).
    const runtimeSources = selectTypedLayoutPassSources({
      featureStates: params.featureStates,
      orderedSources: [],
      includeAllRuntimeModules: true,
    });
    const checkerByFile = collectTypedLayoutPassCheckers({
      featureStates: params.featureStates,
      includeAllRuntimeModules: true,
    });
    for (const state of params.featureStates) {
      state.feature.collectRuntimeCapabilitiesFromRuntimeSources?.({
        manifest: params.manifest,
        orderedSources: runtimeSources,
        checkerByFile,
        bindings: state.bindings,
        featureStates: params.featureStates,
      });
    }

    for (const state of params.featureStates) {
      const runtimeSources = flattenRuntimeSources(state.runtimeModules);
      const runtimeImports = collectRuntimeNativeImports(runtimeSources);
      for (const [featureId, importedNames] of runtimeImports) {
        const target = stateById.get(featureId);
        if (!target) {
          throw new Error(
            `[compile] [feature] runtime de ${state.feature.id} importa ${featureId} não registrado`,
          );
        }
        target.feature.collectRuntimeCapabilitiesFromRuntimeImports?.({
          manifest: params.manifest,
          importedNames,
          featureStates: params.featureStates,
          bindings: target.bindings,
        });
      }
    }

    const signature = JSON.stringify({
      manifest: snapshotManifest(params.manifest),
      runtimeEntries: params.featureStates.map((state) => ({
        id: state.feature.id,
        entries: state.runtimeModules.flatMap((runtimeModule) =>
          runtimeModule.orderedSources.map((sourceFile) => sourceFile.fileName),
        ),
      })),
    });
    if (signature === previousSignature) {
      dedupeSharedRuntimeSources(params.featureStates);
      return;
    }
    previousSignature = signature;
  }
  dedupeSharedRuntimeSources(params.featureStates);
}

/**
 * A runtime file two features' runtimes import (native:http2's engine and
 * native:tls both reach tls/runtime/core/bytes.ts) is in both programs; it is
 * woven once, by the first feature (in registry order) that has it. Runtime
 * names are global, so the other feature's references reach the same binding.
 */
function dedupeSharedRuntimeSources(featureStates: readonly FeatureState[]): void {
  const seen = new Set<string>();
  for (const state of featureStates) {
    for (const runtimeModule of state.runtimeModules) {
      runtimeModule.orderedSources = runtimeModule.orderedSources.filter((sourceFile) => {
        const key = ts.sys.resolvePath(sourceFile.fileName);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
  }
}

export function collectNativeImportAliasSourceByFile(params: {
  featureStates: FeatureState[];
  orderedSources: readonly ts.SourceFile[];
  renamedDeclarations: ReadonlyMap<ts.Node, string>;
  membersOf?: MembersOf;
}): Map<string, string> {
  const exportNamesByFeatureId = collectFeatureExportNamesById(params.featureStates);
  const bindingAliasTargetsByFeatureId = collectBindingAliasTargetsByFeatureId(
    params.featureStates,
  );
  const result = new Map<string, string>();
  for (const sourceFile of params.orderedSources) {
    const prelude = buildNativeImportAliasPrelude(
      sourceFile,
      exportNamesByFeatureId,
      bindingAliasTargetsByFeatureId,
      undefined,
      params.renamedDeclarations,
      params.membersOf,
    ).trim();
    if (prelude.length === 0) continue;
    result.set(sourceFile.fileName, prelude);
  }
  return result;
}

export function injectFeatureRuntimeStatements(params: {
  featureStates: FeatureState[];
  ctx: LoweringContext;
  lowerStatement: (node: ts.Statement, ctx: LoweringContext) => TopLevelStmt[];
  count?: Count;
}): TopLevelStmt[] {
  const out: TopLevelStmt[] = [];
  const bindingAliasTargetsByFeatureId = collectBindingAliasTargetsByFeatureId(
    params.featureStates,
  );
  const loweredBySymbolByFeatureId = new Map<string, ReadonlySet<string>>();
  for (const state of params.featureStates) {
    const names = state.feature.importsLoweredBySymbol;
    if (names && names.length > 0) loweredBySymbolByFeatureId.set(state.feature.id, new Set(names));
  }
  const sources = params.featureStates.reduce((sum, state) => sum + state.runtimeModules.reduce((own, one) => own + one.orderedSources.length, 0), 0);
  let done = 0;
  for (const state of params.featureStates) {
    for (const runtimeModule of state.runtimeModules) {
      for (const sourceFile of runtimeModule.orderedSources) {
        params.count?.(done, sources);
        done += 1;
        const aliasBlocks = [
          runtimeModule.importAliasSourceByFile.get(sourceFile.fileName)?.trim() ?? "",
          buildNativeImportAliasPrelude(
            sourceFile,
            undefined,
            bindingAliasTargetsByFeatureId,
            loweredBySymbolByFeatureId,
          ).trim(),
        ].filter((entry) => entry.length > 0);
        if (aliasBlocks.length > 0) {
          const aliasSf = parseGeneratedSource(`${sourceFile.fileName}.__ntsc_import_alias.ts`, aliasBlocks.join("\n"));
          params.ctx.sourceFile = aliasSf;
          for (const node of aliasSf.statements) {
            out.push(...params.lowerStatement(node, params.ctx));
          }
        }
        params.ctx.sourceFile = sourceFile;
        for (const node of sourceFile.statements) {
          out.push(...params.lowerStatement(node, params.ctx));
        }
      }
    }
  }
  return out;
}

export function transformStatementsByFeatures(params: {
  featureStates: FeatureState[];
  statements: TopLevelStmt[];
  checker: ts.TypeChecker;
  orderedSources: readonly ts.SourceFile[];
  artifactMode: "executable" | "shared";
  topLevelRenames?: ReadonlyMap<string, string>;
  count?: Count;
}): TopLevelStmt[] {
  const orderedFeatureStates = sortFeatureStatesByDependencies(params.featureStates);
  // Primitive facts are valid across runtime modules without opting their object
  // layouts into fixed-layout lowering.
  const orderedSources = selectTypedLayoutPassSources({ ...params, includeAllRuntimeModules: true });
  const checkerByFile = collectTypedLayoutPassCheckers({ ...params, includeAllRuntimeModules: true });
  let transformedStatements = params.statements;
  for (const [at, state] of orderedFeatureStates.entries()) {
    params.count?.(at, orderedFeatureStates.length);
    transformedStatements = state.feature.transformStatements({
      statements: transformedStatements,
      checker: params.checker,
      orderedSources,
      checkerByFile,
      runtimeModules: state.runtimeModules,
      bindings: state.bindings,
      artifactMode: params.artifactMode,
      topLevelRenames: params.topLevelRenames,
    });
  }
  return transformedStatements;
}

export function collectFeatureSkipNames(
  featureStates: FeatureState[],
): Set<string> {
  const namesToSkip = new Set<string>();
  for (const state of featureStates) {
    state.feature.extendSkipNames(namesToSkip, state.bindings);
  }
  return namesToSkip;
}

/**
 * Achata os requisitos de link declarados via `native:link` em argumentos de
 * linker. Fica aqui, e nao em index.ts, porque so features/* importa o interior
 * de uma feature (ver scripts/check-architecture.ts).
 */
export function collectLinkRequirements(
  featureStates: FeatureState[],
): string[] {
  for (const state of featureStates) {
    if (state.feature.id !== "native:link") continue;
    const bindings = state.bindings as NativeLinkBindings;
    if (!bindings?.hasNativeLink) return [];
    return nativeLinkArguments(bindings);
  }
  return [];
}

/** O que o programa pede ao app em volta dele com `whenExtended` (`native:link`), fora as permissões do Android, que vêm de mais de uma feature. */
export function collectAppNeeds(featureStates: FeatureState[]): { androidServices?: Record<string, Record<string, string>>; infoPlist?: Record<string, string[]> } {
  const bindings = featureStates.find((state) => state.feature.id === "native:link")?.bindings as NativeLinkBindings | undefined;
  const { androidServices, infoPlist } = bindings?.needs ?? {};
  return { ...(androidServices === undefined ? {} : { androidServices }), ...(infoPlist === undefined ? {} : { infoPlist }) };
}

/** As permissões do Android de que o programa precisa, sem repetir e em ordem. */
export function collectAndroidPermissions(featureStates: FeatureState[]): string[] {
  return [...new Set(featureStates.flatMap((state) => state.feature.androidPermissions?.(state.bindings) ?? []))].sort();
}

/**
 * DLLs de sistema importadas por `foreign.lib("<dll>")` e os simbolos usados de
 * cada uma, pelo programa e pelos runtimes tecidos nele. So existem no alvo
 * windows (a validacao recusa nos demais); quem liga gera a biblioteca de
 * importacao a partir deste mapa.
 */
export function collectImportLibraries(
  featureStates: FeatureState[],
  checker: ts.TypeChecker,
): Record<string, string[]> {
  const imports = new Map<string, Set<string>>();
  const add = (found: Map<string, string[]>): void => {
    for (const [library, symbols] of found) {
      const known = imports.get(library) ?? new Set<string>();
      for (const symbol of symbols) known.add(symbol);
      imports.set(library, known);
    }
  };
  for (const state of featureStates) {
    if (state.feature.id === "native:ffi") add(nativeFfiSystemLibraryImports(state.bindings as NativeFfiBindings));
    // With the checker of the program, as when these calls are resolved (lowerSelfHostedRuntimeSystemCalls).
    for (const module of state.runtimeModules) add(nativeFfiRuntimeLibraryImports(module.orderedSources, checker));
  }
  return Object.fromEntries([...imports].sort(([left], [right]) => (left < right ? -1 : 1))
    .map(([library, symbols]) => [library, [...symbols].sort()]));
}

export function selectTypedLayoutPassSources(params: {
  featureStates: FeatureState[];
  orderedSources: readonly ts.SourceFile[];
  includeAllRuntimeModules?: boolean;
}): readonly ts.SourceFile[] {
  const selected = [...params.orderedSources];
  const seen = new Set(selected.map((sourceFile) => sourceFile.fileName));
  for (const state of params.featureStates) {
    for (const runtimeModule of state.runtimeModules) {
      if (!params.includeAllRuntimeModules && !runtimeModule.includeInTypedLayoutPass) continue;
      for (const sourceFile of runtimeModule.orderedSources) {
        if (seen.has(sourceFile.fileName)) continue;
        seen.add(sourceFile.fileName);
        selected.push(sourceFile);
      }
    }
  }
  return selected;
}

export function collectTypedLayoutPassCheckers(params: {
  featureStates: FeatureState[];
  includeAllRuntimeModules?: boolean;
}): Map<string, ts.TypeChecker> {
  const selected = new Map<string, ts.TypeChecker>();
  for (const state of params.featureStates) {
    for (const runtimeModule of state.runtimeModules) {
      if (!params.includeAllRuntimeModules && !runtimeModule.includeInTypedLayoutPass) continue;
      for (const sourceFile of runtimeModule.orderedSources) {
        if (!selected.has(sourceFile.fileName)) selected.set(sourceFile.fileName, runtimeModule.checker);
      }
    }
  }
  return selected;
}
