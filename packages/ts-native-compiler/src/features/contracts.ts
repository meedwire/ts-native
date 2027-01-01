/**
 * Feature module contracts for compile pipeline composition.
 */
import type { MembersOf } from "./module-members.ts";
import ts from "typescript";
import type { TopLevelStmt } from "../ir/nodes.ts";
import type { RuntimeCapabilityManifest } from "../runtime/capability-types.ts";

export interface FeatureDescriptor {
  featureId: string;
  feature: AnyFeatureModule;
  rootDir: string;
  requiresFeatures: string[];
  runtimeEntries: string[];
  source: "core" | "external";
  packageName?: string;
}

export interface FeatureRuntimeModuleSpec {
  entryPath: string;
  includeInTypedLayoutPass?: boolean;
}

export interface PreparedFeatureRuntimeModule extends FeatureRuntimeModuleSpec {
  orderedSources: ts.SourceFile[];
  importAliasSourceByFile: Map<string, string>;
  /** Exported name -> name of the runtime binding that holds it. */
  exportNames: Map<string, string>;
  checker: ts.TypeChecker;
  /** The runtime's program and every source it lowered, before sources shared with another runtime are deduplicated. */
  program: ts.Program;
  allSources: readonly ts.SourceFile[];
}

export interface FeatureState<TBindings = unknown> {
  descriptor: FeatureDescriptor;
  feature: AnyFeatureModule;
  bindings: TBindings;
  runtimeModules: PreparedFeatureRuntimeModule[];
}

export interface FeatureCollectRuntimeCapabilitiesParams<TBindings> {
  manifest: RuntimeCapabilityManifest;
  orderedSources: readonly ts.SourceFile[];
  /** A name means what its symbol says: the same text in another file may be something else. */
  checkerByFile: ReadonlyMap<string, ts.TypeChecker>;
  bindings: TBindings;
  featureStates: FeatureState[];
}

/** Opt-in discovery of primitive dependencies in independently prepared runtimes. */
export type FeatureCollectRuntimeCapabilitiesFromSourcesParams<TBindings> = FeatureCollectRuntimeCapabilitiesParams<TBindings>;

export interface FeatureCollectRuntimeCapabilitiesFromImportsParams<TBindings = unknown> {
  manifest: RuntimeCapabilityManifest;
  importedNames: Set<string>;
  featureStates: FeatureState[];
  /** The feature's own bindings: where a feature without a manifest key records a runtime's use. */
  bindings: TBindings;
}

export interface FeatureValidatePrerequisitesParams<TBindings> {
  bindings: TBindings;
  featureStates: FeatureState[];
  /** Plataforma alvo da compilacao (indefinida = a do host). */
  platform?: string;
}

export interface FeatureRuntimeModulesParams<TBindings, TCapabilities> {
  bindings: TBindings;
  capabilities: TCapabilities;
  featureStates: FeatureState[];
}

export interface FeatureTransformStatementsParams<TBindings> {
  statements: TopLevelStmt[];
  checker: ts.TypeChecker;
  /** Checker owning each runtime AST; user sources use checker as their fallback. */
  checkerByFile?: ReadonlyMap<string, ts.TypeChecker>;
  orderedSources: readonly ts.SourceFile[];
  runtimeModules: PreparedFeatureRuntimeModule[];
  bindings: TBindings;
  artifactMode: "executable" | "shared";
  /**
   * Plano de rename por colisao de simbolo de topo (`${arquivo}:${inicio}` ->
   * nome novo), o mesmo que o lowering aplicou. Uma feature que casa
   * declaracoes da IR pelo nome precisa dele: o nome na IR ja e o renomeado.
   */
  topLevelRenames?: ReadonlyMap<string, string>;
}

/** The modules `<scheme>:<name>` of a program, written from what the system declares, and the files of its language that the program imports. */
export interface SystemModules {
  scheme: string;
  /** The end of the name of those files: `.swift`. A language that a program imports no file of has none. */
  extension?: string;
  /** The targets that have them. */
  platforms: readonly string[];
  generate(params: SystemModulesParams): SystemModuleFiles;
}
export interface SystemModuleFiles {
  /** The source of each file to add: `path(name)` is the one that `<scheme>:<name>` opens, or the import of a file of the program. */
  files: Map<string, string>;
  /** Those of them that only declare: what the program does not reach in them is not compiled. */
  declaring?: readonly string[];
  /** A `.jar` that goes with the app. */
  javaClasses?: string;
}
export interface SystemModulesParams {
  names: readonly string[];
  /** The files of its language that the program imports. */
  code: readonly string[];
  arch: string;
  iosDeploymentTarget: string;
  /** Every name written in the program, and every `Name.member`: what is not among them is not written. An editor has none, and gets only types. */
  words?: ReadonlySet<string>;
  /** For an editor: the names that the project imports. */
  imported?: ReadonlySet<string>;
  platform: string;
  artifactMode: "executable" | "shared";
  /** The file that is being made. */
  output?: string;
  path: (name: string) => string;
}

export interface FeatureModule<TBindings, TCapabilities> {
  id: string;
  /**
   * Named imports this feature rewrites at each use by import symbol (native
   * singletons): a runtime module that renames one (`crypto as cpu`) gets no
   * `const` alias for it, since no runtime value carries that name.
   */
  importsLoweredBySymbol?: readonly string[];
  /**
   * Functions of the runtime of this feature that the host of a library looks up by name (`dlsym`, `GetProcAddress`) and that are not `abi.c`. Nothing in the
   * program names them, so `pipeline/unreached-declarations.ts` keeps what is here; `pipeline/host-names.test.ts` tells of one that is missing.
   */
  calledByHost?: readonly string[];
  systemModules?: SystemModules;
  /** `membersOf`: what the program takes of the object that `import x from` or `import * as x from` binds. */
  collectBindings(program: ts.Program, membersOf: MembersOf): TBindings;
  /** The permissions that Android asks of an app for what the program does with this feature. */
  androidPermissions?(bindings: TBindings): readonly string[];
  collectRuntimeCapabilities(
    params: FeatureCollectRuntimeCapabilitiesParams<TBindings>,
  ): void;
  collectRuntimeCapabilitiesFromRuntimeSources?(
    params: FeatureCollectRuntimeCapabilitiesFromSourcesParams<TBindings>,
  ): void;
  collectRuntimeCapabilitiesFromRuntimeImports?(
    params: FeatureCollectRuntimeCapabilitiesFromImportsParams<TBindings>,
  ): void;
  runtimeCapabilitiesFromManifest(params: {
    manifest: RuntimeCapabilityManifest;
    bindings: TBindings;
    featureStates: FeatureState[];
  }): TCapabilities;
  validatePrerequisites?(
    params: FeatureValidatePrerequisitesParams<TBindings>,
  ): string[];
  runtimeModules(
    params: FeatureRuntimeModulesParams<TBindings, TCapabilities>,
  ): FeatureRuntimeModuleSpec[];
  transformStatements(
    params: FeatureTransformStatementsParams<TBindings>,
  ): TopLevelStmt[];
  /** The module variables that are declarations for the compiler and no value of the program (`const open = foreign.lib("c")…`), by the name they have in the IR. */
  compiledNames?(bindings: TBindings, renames: ReadonlyMap<string, string>): ReadonlySet<string>;
  extendSkipNames(namesToSkip: Set<string>, bindings: TBindings): void;
}

export type AnyFeatureModule = FeatureModule<unknown, unknown>;
