/**
 * Native TypeScript Compiler - main entry
 * Pipeline: TS source -> Parser (TS Compiler API) -> IR -> LLVM/Assembly
 */

import { parseGeneratedSource } from "./ir/source-node.ts";
import ts from "typescript";
import { exportsOf, moduleNameError, type ProgramExports } from "./features/exports/index.ts";
import { createSystemProgram } from "./pipeline/system-modules.ts";
import { realpathSync } from "fs";
import { createRequire } from "module";
import { basename, dirname, resolve } from "path";
import type { AsmObjectFormat, AsmPlatform } from "@meedwire/ts-native-asm";
import { findAccessorFieldDivergences } from "./parser/accessor-field-divergence.ts";
import { lowerExpression, lowerStatement } from "./parser/lower.ts";
import type { TopLevelStmt } from "./ir/nodes.ts";
import { stripUnusedClassConstructs } from "./pipeline/class-construct.ts";
import { moduleMembersOf, wholeModuleObjects } from "./features/module-members.ts";
import { stripUnreachedDeclarations, topLevelNamesOf } from "./pipeline/unreached-declarations.ts";
import { unreachedOf } from "./pipeline/unreached-members.ts";
import { stripUnreadFunctionProperties } from "./pipeline/function-properties.ts";
import { emitProgram, type EmitOptions } from "./llvm/emit.ts";
import type { LiveCompile } from "./live/session.ts";
import { BUILTIN_ERRORS_PRELUDE_FILE, builtinErrorPrelude } from "./parser/builtin-errors.ts";
import { collectNativeAbiAnnotations, collectNativeAbiAnnotationsWithChecker, collectSemanticErrors, collectSemanticHints, collectSyntacticErrors, collectTopLevelSymbolCollisions, collectNativeBindingCollisions, collectRuntimeNameCollisions, collectRuntimeReservedNames, planRuntimeTopLevelRenames, planTopLevelSymbolRenames, formatTsDiagnostic } from "./pipeline/diagnostics.ts";
import {
  collectImportedNativeModules,
  loadExternalFeatureDescriptors,
} from "./pipeline/external-features.ts";
import { createNativeTsCompilerOptions, platformModuleSuffixes, resolveModuleVariants } from "./pipeline/compiler-options.ts";
import {
  findProjectRoot,
  nodeModulesPackageOf,
  packageNameOf,
} from "./pipeline/workspace-modules.ts";
import {
  collectMissingVirtualModuleProviderErrors,
  loadVirtualModules,
} from "./pipeline/virtual-modules.ts";
import {
  buildFeatureGraph,
  loadCoreFeatureDescriptors,
} from "./pipeline/feature-graph.ts";
import {
  collectTypedLayoutPassCheckers,
  collectFeatureExportNamesById,
  collectFeatureSkipNames,
  collectAndroidPermissions,
  collectAppNeeds,
  collectLinkRequirements,
  collectImportLibraries,
  collectNativeImportAliasSourceByFile,
  createFeatureStates,
  injectFeatureRuntimeStatements,
  prepareFeatureRuntimeModules,
  requireFeatureState,
  selectTypedLayoutPassSources,
  transformStatementsByFeatures,
  validateFeaturePrerequisites,
} from "./pipeline/features.ts";
import {
  collectNativeJniIntegrationErrors,
  collectNativeJniPipelineMetadata,
  createNativeJniLoweringSources,
  hydrateNativeJniFeatureBindings,
} from "./pipeline/jni.ts";
import {
  collectCapturedVars,
  createLoweringContext,
  lowerProgramSourceStatements,
} from "./pipeline/lowering.ts";
import { lateNames, waitingModules } from "./pipeline/module-await.ts";
import { writesIterator } from "./parser/own-iterator.ts";
import { buildImportAliasPreludes, MissingCodeError, prepareLocalModulesP1, prepareModulesP1, type MissingCode } from "./runtime/module-p1.ts";
import {
  augmentRuntimeCapabilityManifestFromStatements,
  collectRuntimeCapabilityManifest,
} from "./runtime/manifest.ts";
import { distinctLocalsPass } from "./optimizer/distinct-locals-pass.ts";
import { textAppendPass } from "./optimizer/text-append-pass.ts";
import { rawModuleNamesPass } from "./optimizer/raw-module-names-pass.ts";
import { optimizeProgram, type OptLevel } from "./optimizer/index.ts";
import { exactLiterals } from "./optimizer/facts.ts";
import { resolveTypedLayoutPass } from "./optimizer/resolve-typed-layout-pass.ts";
import { collectTsNativeStrongDiagnostics } from "./strict/native-strong.ts";
import { explainUnknown } from "./strict/unknown-names.ts";
import { forkAdvice, reportPackage } from "./strict/package-report.ts";
import {
  featureRegistry,
  namesCalledByHost,
  nativeConsoleFeature,
  nativeObjectsFeature,
  nativePerformanceFeature,
  nativeTestFeature,
} from "./features/registry.ts";
import type { NativeConsoleBindings } from "./features/console/index.ts";
import type { NativeObjectsBindings } from "./features/objects/index.ts";
import type { NativePerformanceBindings } from "./features/performance/index.ts";
import type { NativeTestBindings } from "./features/test/index.ts";
import { planNativeObjects } from "./features/native-object/index.ts";
import { planThreads } from "./features/threads/plan.ts";
import { threadProgram } from "./features/threads/index.ts";
import { nativeReactFeature } from "./features/react/index.ts";
import type { NativeReactBindings, NativeReactModule } from "./features/react/index.ts";
import type { Progress } from "./progress.ts";

export interface CompileOptions {
  entry: string;
  output?: string;
  arch?: "x86_64" | "arm64" | "armv7";
  optLevel?: OptLevel;
  artifactMode?: "executable" | "shared";
  platform?: AsmPlatform;
  iosDeploymentTarget?: string;
  format?: AsmObjectFormat;
  // Compile-time module variants (`x.<name>.ts` before `x.<platform>.ts`); `NTSC_VARIANTS` adds to them.
  variants?: string[];
  // Self-host selected runtime pieces in TS instead of linking their C files.
  selfHostRuntime?: { timers?: boolean; gc?: boolean; text?: boolean; renderer?: boolean };
  // Stop after the front-end checks and report every Strong, annotation and
  // TypeScript error together (a normal compile stops at the first group);
  // nothing is lowered. Success means the program would reach lowering.
  diagnosticsOnly?: boolean;
  /** The name of the module of Swift, or of the object of Kotlin, that shows what the entry of a library exports. */
  module?: string;
  /** Set by a session that changes the program while it runs (`live/session.ts`). */
  live?: LiveCompile;
  /** What nothing uses stays in the program (`--keep-dead`). */
  keepDead?: boolean;
  /** What the program that is changed while it runs is told, to find who changes it. Only who makes its virtual modules reads it. */
  liveChannel?: string;
  /** Told of each step, for who waits (`progress.ts`). */
  progress?: Progress;
}

export type CompilerDiagnosticSeverity = "error" | "warning";

export type CompilerDiagnosticSource =
  | "compiler"
  | "external-feature"
  | "feature"
  | "jni"
  | "strict"
  | "symbol-collision"
  | "system-module"
  | "typescript";

export interface CompilerDiagnostic {
  severity: CompilerDiagnosticSeverity;
  source: CompilerDiagnosticSource;
  message: string;
  formatted: string;
  code?: string;
  file?: string;
  line?: number;
  character?: number;
}

export interface CompileToAssemblyResult {
  assembly: string;
  ir: string;
  success: boolean;
  diagnostics: CompilerDiagnostic[];
  nativeRuntimeSources?: string[];
  // True when the generated `.s` weaves the self-hosted TS timer kernel, which
  // calls libpthread. The link driver (cli.ts) must add `-pthread` on non-darwin
  // targets even though no C source is linked (darwin resolves pthread via
  // libSystem). Independent of the `--self-host` CLI flag, since self-hosting is
  // now the unconditional default whenever timers are used.
  linkPthread?: boolean;
  // Argumentos de linker declarados pelo proprio TS via `native:link`
  // (`framework("Security")`, `library("objc")`, `linkFlag("-Wl,...")`), na
  // ordem canonica frameworks -> bibliotecas -> flags cruas. Quem linka
  // concatena. Ver features/link/bindings.ts para o porque.
  linkRequirements?: string[];
  /** With `module`: what the library shows, and whether another thread may sleep until one of its timers is due. */
  exports?: { shown: ProgramExports; hasTimers: boolean };
  /** The `.jar` files, made of what the program imports in Kotlin, that go with an app of Android. */
  javaClasses?: string[];
  /** Android: the permissions that the program needs in the manifest of the app it goes in. */
  androidPermissions?: string[];
  /** The services of that manifest, and the lists of the Info.plist of an app of Apple, that `whenExtended` of `native:link` asks for. */
  androidServices?: Record<string, Record<string, string>>;
  infoPlist?: Record<string, string[]>;
  // Windows: DLL de sistema -> simbolos importados por `foreign.lib("<dll>")`.
  // O link gera a biblioteca de importacao de cada uma (ver ts-native-module-kit).
  importLibraries?: Record<string, string[]>;
  reactModules?: NativeReactModule[];
}

export interface CompilerSession {
  nativeTypesRoot: string;
  compilerOptions: ts.CompilerOptions;
  builtInFeatureIds: Set<string>;
  coreFeatureDescriptors: ReturnType<typeof loadCoreFeatureDescriptors>;
  compileToAssembly(options: CompileOptions): CompileToAssemblyResult;
}

function createMessageDiagnostic(params: {
  severity: CompilerDiagnosticSeverity;
  source: CompilerDiagnosticSource;
  message: string;
  formatted?: string;
  code?: string;
}): CompilerDiagnostic {
  return {
    severity: params.severity,
    source: params.source,
    message: params.message,
    formatted: params.formatted ?? params.message,
    code: params.code,
  };
}

function createTsDiagnostic(
  severity: CompilerDiagnosticSeverity,
  diag: ts.Diagnostic,
  checker: ts.TypeChecker | null = null,
): CompilerDiagnostic {
  const explained = checker === null ? null : explainUnknown(diag, checker);
  const message = explained ?? ts.flattenDiagnosticMessageText(diag.messageText, "\n");
  const location =
    diag.file && typeof diag.start === "number"
      ? diag.file.getLineAndCharacterOfPosition(diag.start)
      : null;
  return {
    severity,
    source: "typescript",
    code: `TS${diag.code}`,
    message,
    formatted: `[compile] ${formatTsDiagnostic(explained === null ? diag : { ...diag, messageText: explained })}`,
    file: diag.file?.fileName,
    line: location ? location.line + 1 : undefined,
    character: location ? location.character + 1 : undefined,
  };
}

/** For each package without code to compile: what keeps it out, as warnings, and the error with how to fork it. */
function missingCodeDiagnostics(missing: readonly MissingCode[], session: CompilerSession, projectRoot: string): CompilerDiagnostic[] {
  const nativeModules = new Set(featureRegistry.map((feature) => feature.id));
  const errorOf = (message: string): CompilerDiagnostic => createMessageDiagnostic({ severity: "error", source: "compiler", message, formatted: `[compile] ${message}` });
  return [...Map.groupBy(missing, (one) => packageNameOf(one.specifier))].flatMap(([name, uses]) => {
    const [first] = uses;
    if (name === undefined || first === undefined) return uses.map((one) => errorOf(one.message));
    const specifiers = [...new Set(uses.map((one) => one.specifier))];
    const { found, files, dependencies } = reportPackage({
      specifiers, importer: first.importer, compilerOptions: session.compilerOptions, typeRoots: [session.nativeTypesRoot], nativeModules,
    });
    const warnings = found.map(({ message: what, file, line, column, count }): CompilerDiagnostic => {
      const message = `[pacote ${name}] ${what}${count === 1 ? "" : ` (${count} lugares)`}`;
      return { severity: "warning", source: "strict", message, formatted: `[compile] ${message} at ${file}:${line}:${column}`, file, line, character: column };
    });
    const total = found.reduce((sum, one) => sum + one.count, 0), where = `${files} arquivo(s)${dependencies.length === 0 ? "" : ` (inclui ${dependencies.join(", ")})`}`;
    const measured = files === 0 ? "" : total === 0
      ? `\nO JavaScript dele, em ${where}, não quebra nenhuma regra que se veja daqui: falta estar em TypeScript.`
      : `\nIncompatibilidades: ${total}, de ${found.length} tipo(s), avisadas acima, em ${where}.`;
    return [...warnings, errorOf(`${first.message}${measured}\n${forkAdvice(name, specifiers, first.importer, projectRoot)}`)];
  });
}

/** How to fork each installed package, written in TypeScript, that has one of these errors. */
function forkErrors(errors: readonly CompilerDiagnostic[], sources: readonly ts.SourceFile[], entry: string, projectRoot: string): CompilerDiagnostic[] {
  const names = new Set(sources.filter((source) => errors.some((one) => one.formatted.includes(`${source.fileName}:`))).flatMap((source) => nodeModulesPackageOf(source.fileName) ?? []));
  return [...names].map((name) => {
    const message = `[module] o pacote "${name}" está em TypeScript, mas não compila no modo TS Native Strong.\n${forkAdvice(name, [name], entry, projectRoot)}`;
    return createMessageDiagnostic({ severity: "error", source: "compiler", message, formatted: `[compile] ${message}` });
  });
}

function printCompilerDiagnostic(diag: CompilerDiagnostic): void {
  if (diag.severity === "warning") {
    console.warn(diag.formatted);
  } else {
    console.error(diag.formatted);
  }
}

export function createCompilerSession(): CompilerSession {
  const session: CompilerSession = {
    nativeTypesRoot: realpathSync(createRequire(import.meta.url).resolve("@meedwire/ts-native-types/index.d.ts")),
    compilerOptions: createNativeTsCompilerOptions(),
    builtInFeatureIds: new Set<string>(
      featureRegistry.map((feature) => feature.id),
    ),
    coreFeatureDescriptors: loadCoreFeatureDescriptors({
      registry: featureRegistry,
    }),
    compileToAssembly(options: CompileOptions): CompileToAssemblyResult {
      return compileToAssembly(options, session);
    },
  };
  return session;
}

/** A getter read through a type that declares the property as a field is a read of a missing slot. */
function accessorFieldErrors(sources: readonly ts.SourceFile[], checker: ts.TypeChecker): CompilerDiagnostic[] {
  return findAccessorFieldDivergences(sources, checker)
    .map((divergence) => createMessageDiagnostic({ severity: "error", source: "strict", message: divergence.message }));
}

export function compileToAssembly(
  options: CompileOptions,
  session: CompilerSession = createCompilerSession(),
): CompileToAssemblyResult {
  const diagnostics: CompilerDiagnostic[] = [];
  const fail = (
    nextDiagnostics: CompilerDiagnostic | CompilerDiagnostic[],
  ): CompileToAssemblyResult => {
    diagnostics.push(
      ...(Array.isArray(nextDiagnostics) ? nextDiagnostics : [nextDiagnostics]),
    );
    return { assembly: "", ir: "", success: false, diagnostics };
  };

  const { progress } = options;
  try {
    progress?.step("read");
    const projectRoot =
      findProjectRoot(options.entry) ??
      findProjectRoot(process.cwd()) ??
      dirname(resolve(options.entry));
    const externalFeatures = loadExternalFeatureDescriptors({
      entry: options.entry,
      builtInFeatureIds: session.builtInFeatureIds,
    });
    if (externalFeatures.errors.length > 0) {
      return fail(
        externalFeatures.errors.map((message) =>
          createMessageDiagnostic({
            severity: "error",
            source: "external-feature",
            message,
          }),
        ),
      );
    }

    // On Windows an EXE and a DLL are the same code, linked in two ways. What a program that ends has besides is in its features:
    // the timers it waits for.
    const imageMode = options.platform === "windows" ? "shared" : options.artifactMode ?? "executable";
    const compilerOptions = {
      ...session.compilerOptions,
      moduleSuffixes: platformModuleSuffixes(options.platform, resolveModuleVariants(options.variants)),
    };
    // Modulos virtuais de aplicacao vem de provedores declarados pelas
    // dependencias do projeto (ver pipeline/virtual-modules.ts). O compilador
    // nao sabe o que e um bridge de UI: ele so injeta os modulos declarados.
    const virtualModules = loadVirtualModules({
      context: {
        entryPath: options.entry,
        compilerOptions: compilerOptions as unknown as Record<string, unknown>,
        projectRoot,
        artifactMode: options.artifactMode,
        platform: options.platform,
        format: options.format,
        ...(options.live === undefined ? {} : { live: { channel: options.liveChannel ?? "" } }),
      },
    });
    if (virtualModules.errors.length > 0) {
      return fail(
        virtualModules.errors.map((message) =>
          createMessageDiagnostic({
            severity: "error",
            source: "virtual-module",
            message,
          }),
        ),
      );
    }
    const appVirtualModules = virtualModules.modules;
    const syntheticJniHostModules = appVirtualModules.filter(
      (entry) => entry.providesSyntheticJniHost,
    );
    const jniExcludedVirtualPaths = new Set(
      appVirtualModules
        .filter((entry) => entry.excludeFromJniMetadata)
        .map((entry) => entry.virtualPath),
    );
    const virtualFiles = new Map<string, string>();
    for (const entry of appVirtualModules) {
      virtualFiles.set(entry.virtualPath, entry.source);
    }
    const rootNames = [
      options.entry,
      session.nativeTypesRoot,
      ...externalFeatures.typeRoots,
    ];
    for (const entry of appVirtualModules) rootNames.push(entry.virtualPath);
    const target = options.platform ?? process.platform, moduleName = options.module;
    const wrongModule = moduleName === undefined ? undefined : moduleNameError(moduleName, target, options.artifactMode === "shared");
    if (wrongModule !== undefined) return fail(createMessageDiagnostic({ severity: "error", source: "compiler", message: wrongModule }));
    let moduleExports: ProgramExports | undefined, exportsPath: string | undefined;
    const systemProgram = createSystemProgram({
      rootNames,
      compilerOptions,
      projectRoot,
      virtualFiles,
      providers: featureRegistry.flatMap((feature) => feature.systemModules ?? []),
      platform: options.platform ?? process.platform,
      artifactMode: imageMode,
      output: options.output,
      arch: options.arch ?? (process.arch === "arm64" ? "arm64" : "x86_64"),
      iosDeploymentTarget: options.iosDeploymentTarget ?? "15.1",
      finish: moduleName === undefined ? undefined : (made) => {
        const { exports, bridge } = exportsOf({ program: made, entry: options.entry, written: [...virtualFiles.keys()], module: moduleName, platform: target });
        moduleExports = exports;
        if (bridge === undefined) return undefined;
        exportsPath = resolve(projectRoot, ".native-modules/exports/bridge.ts");
        return { path: exportsPath, source: bridge };
      },
    });
    if (systemProgram.errors.length > 0) {
      return fail(systemProgram.errors.map((message) => createMessageDiagnostic({ severity: "error", source: "system-module", message, formatted: `[compile] ${message}` })));
    }
    const program = systemProgram.program;

    const sourceFile = program.getSourceFile(options.entry);
    if (!sourceFile) {
      return fail(
        createMessageDiagnostic({
          severity: "error",
          source: "compiler",
          message: `entry não encontrado no programa: ${options.entry}`,
          formatted: `[compile] entry não encontrado no programa: ${options.entry}`,
        }),
      );
    }

    // Trava: app de UI (JSX de pacote ou import de CSS) sem nenhum provedor de
    // modulos virtuais compilava em silencio para runtime puro, sem bridge.
    const missingProviderErrors = collectMissingVirtualModuleProviderErrors({
      entryPath: options.entry,
      providers: virtualModules.providers,
      packageJsonPath: virtualModules.packageJsonPath,
      program,
    });
    if (missingProviderErrors.length > 0) {
      return fail(
        missingProviderErrors.map((message) =>
          createMessageDiagnostic({
            severity: "error",
            source: "virtual-module",
            message,
          }),
        ),
      );
    }

    const membersOf = options.live === undefined ? moduleMembersOf(program) : wholeModuleObjects;
    const featureStates = createFeatureStates({
      program,
      membersOf,
      descriptors: (() => {
        const graph = buildFeatureGraph({
          core: session.coreFeatureDescriptors,
          external: externalFeatures.descriptors,
        });
        if (graph.errors.length > 0) {
          throw new Error(graph.errors.join("\n"));
        }
        return graph.descriptors;
      })(),
    });
    const nativeConsoleBindings = requireFeatureState<NativeConsoleBindings>(
      featureStates,
      nativeConsoleFeature.id,
    ).bindings;
    const nativeConsoleName = nativeConsoleBindings.consoleName;
    const nativeConsoleNames = new Set(nativeConsoleBindings.consoleNames);
    const nativeObjectsBindings = requireFeatureState<NativeObjectsBindings>(
      featureStates,
      nativeObjectsFeature.id,
    ).bindings;
    const nativeObjectsGetObjectName = nativeObjectsBindings.getObjectName;
    const nativeTestBindings = requireFeatureState<NativeTestBindings>(
      featureStates,
      nativeTestFeature.id,
    ).bindings;
    const hasNativeTest = nativeTestBindings.hasNativeTest;
    if (hasNativeTest) {
      nativeConsoleNames.add("__ntsc_runtime_console");
    }
    const nativePerformanceBindings = requireFeatureState<NativePerformanceBindings>(
      featureStates,
      nativePerformanceFeature.id,
    ).bindings;
    const hasNativePerformance = nativePerformanceBindings.hasNativePerformance;
    const nativeReactBindings = requireFeatureState<NativeReactBindings>(
      featureStates,
      nativeReactFeature.id,
    ).bindings;
    const virtualRootNames = [...appVirtualModules.map((entry) => entry.virtualPath), ...exportsPath === undefined ? [] : [exportsPath]];
    const modulePrep = virtualRootNames.length > 0
      ? prepareModulesP1(program, [options.entry, ...virtualRootNames], options.live !== undefined)
      : prepareLocalModulesP1(program, options.entry, options.live !== undefined);
    const availableNativeFeatures = new Set<string>([
      ...featureRegistry.map((feature) => feature.id),
      ...externalFeatures.descriptors.map((feature) => feature.featureId),
    ]);
    const importedNativeModules = collectImportedNativeModules(modulePrep.orderedSources);
    for (const moduleName of importedNativeModules) {
      if (availableNativeFeatures.has(moduleName)) continue;
      return fail(
        createMessageDiagnostic({
          severity: "error",
          source: "feature",
          message: `[feature] módulo ${moduleName} não instalado/registrado; adicione a dependency da feature correspondente`,
          formatted: `[compile] [feature] módulo ${moduleName} não instalado/registrado; adicione a dependency da feature correspondente`,
        }),
      );
    }

    const jniMetadataSources = modulePrep.orderedSources.filter(
      (entry) => !jniExcludedVirtualPaths.has(entry.fileName),
    );
    const nativeJniMetadata = collectNativeJniPipelineMetadata({
      orderedSources: jniMetadataSources,
      checker: program.getTypeChecker(),
    });
    hydrateNativeJniFeatureBindings({
      featureStates,
      metadata: nativeJniMetadata,
    });
    const nativeJniErrors = collectNativeJniIntegrationErrors({
      metadata: nativeJniMetadata,
      hasSyntheticJniHost: syntheticJniHostModules.length > 0,
    });
    if (nativeJniErrors.length > 0) {
      return fail(
        nativeJniErrors.map((message) =>
          createMessageDiagnostic({
            severity: "error",
            source: "jni",
            message,
          }),
        ),
      );
    }
    const nativeJniLoweringSources = createNativeJniLoweringSources({
      metadata: nativeJniMetadata,
    });

    const syntacticErrors = collectSyntacticErrors(program, modulePrep.orderedSources);
    if (syntacticErrors.length > 0) {
      return fail(syntacticErrors.map((diag) => createTsDiagnostic("error", diag)));
    }

    progress?.step("rules");
    const strictDiagnostics = collectTsNativeStrongDiagnostics({
      program,
      sources: modulePrep.orderedSources,
      count: progress?.count,
    });
    const frontEndErrors: CompilerDiagnostic[] = [];
    if (strictDiagnostics.length > 0) {
      const strictErrors = strictDiagnostics.map((message) =>
        createMessageDiagnostic({ severity: "error", source: "strict", message, formatted: `[compile] ${message}` }));
      if (options.diagnosticsOnly) frontEndErrors.push(...strictErrors);
      else return fail([...strictErrors, ...forkErrors(strictErrors, modulePrep.orderedSources, options.entry, projectRoot)]);
    }

    const nativeAnnotations = collectNativeAbiAnnotations(program, modulePrep.orderedSources);
    if (nativeAnnotations.errors.length > 0) {
      const annotationErrors = nativeAnnotations.errors.map(message => createMessageDiagnostic({ severity: "error", source: "strict", message, formatted: `[compile] ${message}` }));
      if (options.diagnosticsOnly) frontEndErrors.push(...annotationErrors);
      else return fail(annotationErrors);
    }
    progress?.step("types");
    const semanticErrors = collectSemanticErrors(program, modulePrep.orderedSources, nativeAnnotations.spans, progress?.count);
    if (semanticErrors.length > 0) {
      const tsErrors = semanticErrors.map((diagnostic) => createTsDiagnostic("error", diagnostic, program.getTypeChecker()));
      if (options.diagnosticsOnly) frontEndErrors.push(...tsErrors);
      else return fail([...tsErrors, ...forkErrors(tsErrors, modulePrep.orderedSources, options.entry, projectRoot)]);
    }
    if (options.diagnosticsOnly) {
      for (const message of planThreads(program, modulePrep.orderedSources)?.errors ?? []) {
        frontEndErrors.push(createMessageDiagnostic({ severity: "error", source: "feature", message, formatted: `[compile] ${message}` }));
      }
      frontEndErrors.push(...accessorFieldErrors(modulePrep.orderedSources, program.getTypeChecker()));
      if (frontEndErrors.length > 0) return fail([...frontEndErrors, ...forkErrors(frontEndErrors, modulePrep.orderedSources, options.entry, projectRoot)]);
      return { assembly: "", ir: "", success: true, diagnostics };
    }

    const semanticHints = collectSemanticHints(program, modulePrep.orderedSources);
    for (const diag of semanticHints) {
      diagnostics.push(createTsDiagnostic("warning", diag));
    }

    // Colisao de simbolo de topo entre modulos: o escopo do emissor e global e
    // plano, entao dois `const` homonimos em arquivos diferentes fazem as funcoes
    // dos dois lerem o slot do ultimo — miscompile SILENCIOSO. Ver
    // pipeline/diagnostics.ts. O renomeado abaixo resolve; so o que ele recusa vira mensagem.
    // NTSC_STRICT_TOPLEVEL_SYMBOLS=1 promove a colisao a ERRO. Fica opt-in porque
    // a rede e nova sobre um compilador em producao: um projeto que ja esta limpo
    // liga e passa a ser protegido; os demais veem o aviso e limpam no seu ritmo.
    const strictSymbols = process.env.NTSC_STRICT_TOPLEVEL_SYMBOLS === "1";
    const collisions = collectTopLevelSymbolCollisions(modulePrep.orderedSources);
    // Renomeia por modulo o que colide (e SO o que colide): simbolo limpo sai
    // byte a byte igual. Referencias sao resolvidas pelo type checker, entao um
    // nome importado de outro modulo acompanha o rename. O que nao pode ser
    // renomeado com seguranca — alcancado por string ou por ABI — permanece
    // colisao, e cabe ao modo estrito transformar em erro.
    const renamePlan = planTopLevelSymbolRenames({
      program,
      sources: modulePrep.orderedSources,
      collisions,
      cFunctionKeys: nativeAnnotations.cFunctionKeys,
    });
    const reportRefused = (refused: typeof renamePlan.refused): boolean => {
      for (const { collision, reason } of refused) {
        diagnostics.push(
          createMessageDiagnostic({
            severity: strictSymbols ? "error" : "warning",
            source: "symbol-collision",
            message: `\`${collision.name}\` esta no topo de ${collision.files.length} modulos (${collision.files.join(", ")}) e nao pode ser renomeado automaticamente (${reason}): o ultimo vence; renomeie a mao`,
          }),
        );
      }
      return strictSymbols && refused.length > 0;
    };
    if (reportRefused(renamePlan.refused)) return fail([]);
    // The alias preludes were built before the plan; rebuild them so that an
    // aliased import (`import { f as g }`) binds the renamed `f` of its module.
    if (renamePlan.renamedDeclarations.size > 0) {
      const rebuilt = buildImportAliasPreludes(program, modulePrep.orderedSources, renamePlan.renamedDeclarations, modulePrep.orderedSources, options.live !== undefined);
      modulePrep.importAliasSourceByFile = rebuilt.importAliasSourceByFile;
      modulePrep.exportMapByFile = rebuilt.exportMapByFile;
    }

    const threadPlan = planThreads(program, modulePrep.orderedSources);
    if (threadPlan !== undefined && threadPlan.errors.length > 0) {
      return fail(threadPlan.errors.map((message) => createMessageDiagnostic({ severity: "error", source: "feature", message, formatted: `[compile] ${message}` })));
    }

    const prerequisiteErrors = validateFeaturePrerequisites(featureStates, options.platform);
    if (prerequisiteErrors.length > 0) {
      return fail(
        prerequisiteErrors.map((message) =>
          createMessageDiagnostic({
            severity: "error",
            source: "feature",
            message,
          }),
        ),
      );
    }

    progress?.step("runtime");
    const runtimeCapabilityManifest = collectRuntimeCapabilityManifest({
      orderedSources: modulePrep.orderedSources,
      checker: program.getTypeChecker(),
      featureStates,
    });
    // The self-hosted TS timer kernel is now the ONLY timer runtime: whenever the
    // timers feature is enabled, the feature's runtimeModules hook weaves
    // runtime/kernel.ts (which defines every ntsc_timer_* symbol) in place of the
    // C file ntsc_timer_runtime.c. The flag is no longer gated on
    // `selfHostRuntime.timers` — that option is retained on the type for symmetry
    // with the (now moot) GC flag but no longer opts into a C fallback, because
    // there is none. macOS/Android both self-host by default with no env flag.
    runtimeCapabilityManifest.nativeTimers.selfHost =
      runtimeCapabilityManifest.nativeTimers.enabled;
    // Android shared builds must always carry the timer kernel: the web host's
    // Kotlin MainActivity unconditionally spins up a native waiter thread
    // (nativeTimersWaitReady), whose JNI bridge in the generated host calls the
    // kernel's raw abi.c waiters — so those symbols must exist even when the
    // app never uses setTimeout. The feature's runtimeModules hook weaves the
    // kernel (only) when hostWaiter is set.
    // Properties added after creation are woven into executables only.
    runtimeCapabilityManifest.nativeObjects.executable = imageMode === "executable";
    runtimeCapabilityManifest.nativeProcess.hosted = options.artifactMode === "shared";
    runtimeCapabilityManifest.nativeTimers.hostWaiter =
      imageMode === "shared" &&
      options.platform === "android";
    // Every image weaves the collector: an executable that runs for long, such as a server, returns memory as an app does.
    runtimeCapabilityManifest.nativeGc.selfHosted = true;
    const ctx = createLoweringContext(sourceFile);
    if (options.live !== undefined) ctx.state.numberOf = options.live.numberOf;
    // Grows below with the feature runtime modules' own `abi.c(fn)` exports.
    const nativeAbiCFunctionKeys = new Set(nativeAnnotations.cFunctionKeys);
    const nativeAbiRegistrationSites = new Set(nativeAnnotations.registrationSites);
    ctx.nativeAbiCFunctionKeys = nativeAbiCFunctionKeys;
    ctx.nativeAbiRegistrationSites = nativeAbiRegistrationSites;
    // O plano de rename por colisao acompanha o lowering; vazio no caminho normal.
    ctx.topLevelRenames = renamePlan.renames;
    ctx.threads = threadPlan;
    ctx.waitingModules = waitingModules(program, modulePrep.orderedSources);
    ctx.ownIterators = modulePrep.orderedSources.some(writesIterator);
    // A module that arrives while the program runs may be the first one to read a member.
    if (options.live === undefined) ctx.unreached = unreachedOf(program, modulePrep.orderedSources, systemProgram.declaring);
    ctx.ownership = planNativeObjects(program, modulePrep.orderedSources, true);

    prepareFeatureRuntimeModules({
      featureStates,
      manifest: runtimeCapabilityManifest,
      platform: options.platform,
      live: options.live !== undefined,
    });

    const checkerByFile = new Map<string, ts.TypeChecker>();
    for (const source of modulePrep.orderedSources) {
      checkerByFile.set(source.fileName, program.getTypeChecker());
    }
    for (const state of featureStates) {
      for (const runtimeModule of state.runtimeModules) {
        for (const source of runtimeModule.orderedSources) {
          checkerByFile.set(source.fileName, runtimeModule.checker);
        }
      }
    }
    ctx.checkerByFile = checkerByFile;

    // Runtime modules are separate programs, invisible to the collection above;
    // their C ABI exports (the timer kernel's pthread entry and host waiters)
    // must be registered before the shared ctx lowers them.
    for (const state of featureStates) {
      for (const runtimeModule of state.runtimeModules) {
        const runtimeAnnotations = collectNativeAbiAnnotationsWithChecker(
          runtimeModule.checker,
          runtimeModule.orderedSources,
        );
        if (runtimeAnnotations.errors.length > 0) {
          return fail(runtimeAnnotations.errors.map(message => createMessageDiagnostic({ severity: "error", source: "strict", message, formatted: `[compile] ${message}` })));
        }
        for (const key of runtimeAnnotations.cFunctionKeys) nativeAbiCFunctionKeys.add(key);
        for (const key of runtimeAnnotations.registrationSites) nativeAbiRegistrationSites.add(key);
      }
    }

    // Runtime names with generic spellings (`const c` in the timers kernel, the
    // HTTP/2 core's `Frame`) must not share a binding with the program's
    // homonyms: rename them inside their runtime (see planRuntimeTopLevelRenames).
    const allRuntimeModules = featureStates.flatMap((state) => state.runtimeModules);
    // The program's top-level names a woven runtime reserves (what a `native:`
    // import reaches, a runtime's own native import bindings) yield: renamed per
    // module like any collision (`function parse()` beside native:time's parse
    // was a duplicate symbol at link, a `const` would alias silently).
    const nativeBindings = collectNativeBindingCollisions(modulePrep.orderedSources, collectFeatureExportNamesById(featureStates));
    if (reportRefused(nativeBindings.refused)) return fail([]);
    const runtimeNameCollisions = [
      ...collectRuntimeNameCollisions(
        modulePrep.orderedSources,
        collectRuntimeReservedNames(allRuntimeModules),
        new Set(collisions.map((collision) => collision.name)),
      ),
      ...nativeBindings.collisions,
    ];
    if (runtimeNameCollisions.length > 0) {
      const yielded = planTopLevelSymbolRenames({
        program,
        sources: modulePrep.orderedSources,
        collisions: runtimeNameCollisions,
        cFunctionKeys: nativeAnnotations.cFunctionKeys,
      });
      for (const [key, name] of yielded.renames) renamePlan.renames.set(key, name);
      for (const [node, name] of yielded.renamedDeclarations) renamePlan.renamedDeclarations.set(node, name);
      for (const { collision, reason } of yielded.refused) {
        diagnostics.push(createMessageDiagnostic({
          severity: "error",
          source: "symbol-collision",
          message: `\`${collision.name}\` de topo é um nome reservado por um runtime tecido e não pode ser renomeado automaticamente (${reason}); renomeie a mão`,
        }));
      }
      if (yielded.refused.length > 0) return fail([]);
      const rebuilt = buildImportAliasPreludes(program, modulePrep.orderedSources, renamePlan.renamedDeclarations, modulePrep.orderedSources, options.live !== undefined);
      modulePrep.importAliasSourceByFile = rebuilt.importAliasSourceByFile;
      modulePrep.exportMapByFile = rebuilt.exportMapByFile;
    }
    // The program's captures, with every rename known (a renamed function a closure calls).
    collectCapturedVars({
      ctx,
      orderedSources: modulePrep.orderedSources,
      checker: program.getTypeChecker(),
    });
    const accessorErrors = accessorFieldErrors(modulePrep.orderedSources, program.getTypeChecker());
    if (accessorErrors.length > 0) return fail(accessorErrors);
    const runtimePublicNames = new Set<string>();
    for (const runtimeModule of allRuntimeModules) {
      for (const runtimeName of runtimeModule.exportNames.values()) runtimePublicNames.add(runtimeName);
    }
    const runtimeRenames = planRuntimeTopLevelRenames({
      userSources: modulePrep.orderedSources,
      runtimeModules: allRuntimeModules,
      publicNames: runtimePublicNames,
      cFunctionKeys: nativeAbiCFunctionKeys,
    });
    for (const [key, name] of runtimeRenames.renames) renamePlan.renames.set(key, name);

    // Their import alias preludes (`const Y = X`) bind the renamed names.
    if (runtimeRenames.renamedDeclarations.size > 0) {
      for (const runtimeModule of allRuntimeModules) {
        const rebuilt = buildImportAliasPreludes(runtimeModule.program, runtimeModule.allSources, runtimeRenames.renamedDeclarations, runtimeModule.allSources, true);
        const kept = new Set(runtimeModule.orderedSources.map((source) => source.fileName));
        runtimeModule.importAliasSourceByFile = new Map(
          [...rebuilt.importAliasSourceByFile].filter(([fileName]) => kept.has(fileName)),
        );
      }
    }

    // The capture prepass above only saw the user program's sources. Feature
    // runtime modules are lowered through the same ctx below, so their sources
    // must feed the same prepass — otherwise closures inside woven runtime code
    // (e.g. the timer-handle factories capturing `id`) never get an env slot and
    // die at emit with "Unresolved identifier".
    for (const state of featureStates) {
      for (const runtimeModule of state.runtimeModules) {
        collectCapturedVars({
          ctx,
          orderedSources: runtimeModule.orderedSources,
          checker: runtimeModule.checker,
        });
      }
    }

    ctx.nativeExports = collectFeatureExportNamesById(featureStates);
    if (runtimeCapabilityManifest.nativeGlobals.library.includes("frozen")) ctx.freezing = new Set(modulePrep.orderedSources.map((source) => source.fileName));
    // Base classes of `class X extends Error/TypeError/...` in the program or in
    // a woven runtime, lowered before everything else.
    const errorPrelude = builtinErrorPrelude([
      { sources: modulePrep.orderedSources, checker: program.getTypeChecker() },
      ...featureStates.flatMap((state) => state.runtimeModules.map((runtimeModule) => ({
        sources: runtimeModule.orderedSources,
        checker: runtimeModule.checker,
      }))),
    ]);
    const errorPreludeStatements: TopLevelStmt[] = [];
    if (errorPrelude.length > 0) {
      const preludeSource = parseGeneratedSource(BUILTIN_ERRORS_PRELUDE_FILE, errorPrelude);
      const previousSource = ctx.sourceFile;
      ctx.sourceFile = preludeSource;
      for (const node of preludeSource.statements) errorPreludeStatements.push(...lowerStatement(node, ctx));
      ctx.sourceFile = previousSource;
    }
    const runtimeStatements = [
      ...errorPreludeStatements,
      ...injectFeatureRuntimeStatements({
        featureStates,
        ctx,
        lowerStatement,
        count: progress?.count,
      }),
    ];

    const nativeImportAliasSourceByFile = collectNativeImportAliasSourceByFile({
      featureStates,
      orderedSources: modulePrep.orderedSources,
      renamedDeclarations: renamePlan.renamedDeclarations,
      membersOf,
    });
    const importAliasSourceByFile = new Map(modulePrep.importAliasSourceByFile);


    progress?.step("lower");
    const programStatements = lowerProgramSourceStatements({
      count: progress?.count,
      ctx,
      orderedSources:
        nativeJniLoweringSources.length > 0
          ? [...nativeJniLoweringSources, ...modulePrep.orderedSources]
          : modulePrep.orderedSources,
      importAliasSourceByFile,
      hoistedAliasSourceByFile: nativeImportAliasSourceByFile,
      lowerStatement,
      earlier: runtimeStatements,
      compiled: ctx.waitingModules === undefined ? new Set() : new Set(featureStates.flatMap(({ feature, bindings }) => [...feature.compiledNames?.(bindings, renamePlan.renames) ?? []])),
    });

    progress?.step("transform");
    // A class's `__construct` stays only if some `new` targets a class value (KNOWN_ISSUES §210).
    const built = stripUnusedClassConstructs([...runtimeStatements, ...programStatements]);
    // A module that arrives while the program runs may be the first one to read it.
    const lowered = options.live === undefined ? stripUnreadFunctionProperties(built) : built;
    const stmts = rawModuleNamesPass(distinctLocalsPass(lowered, [
      ...modulePrep.orderedSources,
      ...featureStates.flatMap((state) => state.runtimeModules.flatMap((runtimeModule) => runtimeModule.orderedSources)),
    ]));
    const nativeObjectNamesToSkip = collectFeatureSkipNames(featureStates);
    if (nativeConsoleName) {
      nativeObjectNamesToSkip.add(nativeConsoleName);
    }

    const written = transformStatementsByFeatures({
      count: progress?.count,
      featureStates,
      statements: stmts,
      checker: program.getTypeChecker(),
      orderedSources: modulePrep.orderedSources,
      artifactMode: options.artifactMode ?? "executable",
      topLevelRenames: renamePlan.renames,
    });
    // After the features, which write calls of their own.
    const transformedStatements = options.live === undefined && options.keepDead !== true ? stripUnreachedDeclarations(written, namesCalledByHost()) : written;
    const stays = transformedStatements === written ? undefined : topLevelNamesOf(transformedStatements);
    const cut = stays === undefined ? undefined : new Set([...topLevelNamesOf(written)].filter((name) => !stays.has(name)));

    const resolvedTypedLayoutStmts = resolveTypedLayoutPass({
      statements: transformedStatements,
      checker: program.getTypeChecker(),
      checkerByFile: collectTypedLayoutPassCheckers({ featureStates }),
      orderedSources: selectTypedLayoutPassSources({
        featureStates,
        orderedSources: modulePrep.orderedSources,
      }),
      arch: options.arch,
    });

    augmentRuntimeCapabilityManifestFromStatements(
      runtimeCapabilityManifest,
      resolvedTypedLayoutStmts,
      nativeObjectNamesToSkip,
    );

    const optLevel: OptLevel = options.optLevel ?? "O0";
    progress?.step("optimize");
    const optimized = optimizeProgram({
      count: progress?.count,
      statements: resolvedTypedLayoutStmts,
      optLevel,
      sourceFile: basename(options.entry),
      exactLiteralOf: exactLiterals((source) => checkerByFile.get(source.fileName)),
    });

    const emitOptions: EmitOptions = {
      arch: options.arch,
      nativeConsoleNames,
      nativeObjectsGetObjectName,
      sourceFile: basename(options.entry),
      disableExpectToBeFallback: hasNativeTest,
      mainExitCodeVarName: hasNativeTest ? "__ntsc_test_exit_code" : null,
      nativePerformanceEnabled: hasNativePerformance,
      nativePerformanceObserverEnabled:
        runtimeCapabilityManifest.nativePerformance.observer,
      nativePerformanceObjectNames:
        nativePerformanceBindings.performanceNames,
      optLevel,
      optimizationHints: optimized.hints,
      cut,
      runtimeCapabilities: runtimeCapabilityManifest,
      artifactMode: imageMode,
      platform: options.platform,
      iosDeploymentTarget: options.iosDeploymentTarget,
      format: options.format,
      selfHostGc: runtimeCapabilityManifest.nativeGc.selfHosted,
      threads: threadPlan === undefined ? undefined : threadProgram(threadPlan, renamePlan.renames, lateNames(ctx.waitingModules), options.live !== undefined, cut),
    };
    progress?.step("plan");
    const live = options.live?.compiled({
      program, host: systemProgram.host, rootNames, compilerOptions, orderedSources: modulePrep.orderedSources, featureStates, ctx,
      renamedDeclarations: renamePlan.renamedDeclarations, checkerByFile, manifest: runtimeCapabilityManifest, lowered,
      emitOptions, arch: options.arch, artifactMode: options.artifactMode ?? "executable",
    });
    const ir = optimized.statements.length > 0 ? emitProgram(textAppendPass(optimized.statements), { ...emitOptions, live, progress }) : "; no statements";

    // The timer C runtime (ntsc_timer_runtime.c) is gone: when timers are used
    // the self-hosted TS kernel is woven into the generated `.s` (it defines
    // every ntsc_timer_* symbol), so there is nothing to link. The self-hosted
    // kernel does call libpthread, which the link driver must resolve.
    const nativeRuntimeSources: string[] = options.platform === "windows"
      ? [
          resolve(import.meta.dir, "runtime/windows/ntsc_runtime.windows.c"),
          resolve(import.meta.dir, "runtime/windows/ntsc_exception.windows.S"),
        ]
      : [];

    return {
      assembly: ir,
      ir,
      success: true,
      diagnostics,
      nativeRuntimeSources,
      linkPthread: runtimeCapabilityManifest.nativeTimers.selfHost,
      linkRequirements: collectLinkRequirements(featureStates),
      javaClasses: systemProgram.javaClasses,
      exports: moduleExports === undefined ? undefined : { shown: moduleExports, hasTimers: runtimeCapabilityManifest.nativeTimers.selfHost },
      ...(options.platform === "android" ? { androidPermissions: collectAndroidPermissions(featureStates) } : {}),
      ...collectAppNeeds(featureStates),
      ...(options.platform === "windows" ? { importLibraries: collectImportLibraries(featureStates, program.getTypeChecker()) } : {}),
      reactModules: nativeReactBindings.modules.length > 0 ? nativeReactBindings.modules : undefined,
    };
  } catch (error) {
    if (error instanceof MissingCodeError) return fail(missingCodeDiagnostics(error.missing, session, findProjectRoot(options.entry) ?? dirname(resolve(options.entry))));
    let message = error instanceof Error ? error.message : String(error);
    // NTSC_COMPILE_ERROR_STACK=1 (diagnostics only): the catch below flattens every
    // emitter failure to its message, which hides WHERE it came from. Register
    // pressure work (documentation/history/armv7-port.md) needs the emitting call site.
    if (process.env.NTSC_COMPILE_ERROR_STACK && error instanceof Error && error.stack) {
      message += `\n${error.stack}`;
    }
    return fail(
      createMessageDiagnostic({
        severity: "error",
        source: "compiler",
        message,
        formatted: `[compile] ${message}`,
      }),
    );
  }
}

export function compile(options: CompileOptions): {
  ir: string;
  success: boolean;
} {
  const result = compileToAssembly(options);
  for (const diagnostic of result.diagnostics) {
    printCompilerDiagnostic(diagnostic);
  }
  return { ir: result.assembly, success: result.success };
}

export { lowerExpression, lowerStatement } from "./parser/lower.ts";
export { emitLlvmIr, emitAssembly, emitProgram } from "./llvm/emit.ts";
export * from "./ir/nodes.ts";
