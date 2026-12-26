/**
 * External native feature discovery via package dependencies metadata.
 */
import { existsSync, readFileSync, readdirSync, realpathSync } from "fs";
import { dirname, resolve } from "path";
import { createRequire } from "module";
import ts from "typescript";
import type { AnyFeatureModule, FeatureDescriptor } from "../features/contracts.ts";
import { collectWorkspacePackages } from "./workspace-modules.ts";

interface NativeCompilerPackageMeta {
  featureId: string;
  entry: string;
  types: string;
  abiVersion: number;
  requiresFeatures: string[];
  runtimeEntries: string[];
}

export interface ExternalFeatureDescriptor extends FeatureDescriptor {
  packageName: string;
  packageRoot: string;
  typesPath: string;
}

export interface ProjectPackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  workspaces?: string[];
}

const EXTERNAL_FEATURE_ABI_VERSION = 1;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

function isFeatureModuleCandidate(value: unknown): value is AnyFeatureModule {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.collectBindings === "function" &&
    typeof value.collectRuntimeCapabilities === "function" &&
    typeof value.runtimeCapabilitiesFromManifest === "function" &&
    typeof value.runtimeModules === "function" &&
    typeof value.transformStatements === "function" &&
    typeof value.extendSkipNames === "function"
  );
}

export function findPackageRoot(fromPath: string): string | null {
  let current = resolve(fromPath);
  if (!existsSync(current)) {
    current = dirname(current);
  } else if (!readableAsDirectory(current)) {
    current = dirname(current);
  }
  while (true) {
    const candidate = resolve(current, "package.json");
    if (existsSync(candidate)) return current;
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

function readableAsDirectory(path: string): boolean {
  try {
    return readdirSync(path).length >= 0;
  } catch {
    return false;
  }
}

export function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

/**
 * Havia aqui uma segunda cópia desta varredura, que enxergava só o workspace do
 * projeto. Agora existe uma implementação só: a de `workspace-modules.ts`, que
 * junta os pacotes do workspace do compilador como fallback. Assim a descoberta
 * de provedor por dependência e a resolução de import por nome enxergam
 * exatamente o mesmo conjunto de pacotes, pelos mesmos caminhos reais.
 */
export { collectWorkspacePackages };

export function resolveDependencyPackageRoot(
  projectRoot: string,
  workspaceByName: Map<string, string>,
  packageName: string,
): string | null {
  // O mapa do workspace vem primeiro de propósito: ele guarda o caminho REAL do
  // pacote, enquanto `node_modules` de uma instalação `link:` guarda o caminho
  // do symlink — e resolver pelo symlink dá duas identidades ao mesmo módulo.
  const workspace = workspaceByName.get(packageName);
  if (workspace) return workspace;
  // Num monorepo de quem usa, a dependência do pacote fica no `node_modules` da raiz dele.
  for (let folder = projectRoot; ; folder = dirname(folder)) {
    const candidate = resolve(folder, "node_modules", packageName);
    if (existsSync(resolve(candidate, "package.json"))) return realpathSync(candidate);
    if (dirname(folder) === folder) return null;
  }
}

function readNativeCompilerMeta(
  packageRoot: string,
): NativeCompilerPackageMeta | null {
  const pkg = readJson<Record<string, unknown>>(resolve(packageRoot, "package.json"));
  if (!pkg) return null;
  const nativeCompiler = pkg.nativeCompiler;
  if (!isRecord(nativeCompiler)) return null;
  const featureId = nativeCompiler.featureId;
  const entry = nativeCompiler.entry;
  const types = nativeCompiler.types;
  const abiVersion = nativeCompiler.abiVersion;
  const requiresFeatures = nativeCompiler.requiresFeatures;
  const runtimeEntries = nativeCompiler.runtimeEntries;
  if (
    typeof featureId !== "string" ||
    typeof entry !== "string" ||
    typeof types !== "string" ||
    typeof abiVersion !== "number" ||
    !Array.isArray(requiresFeatures) ||
    !requiresFeatures.every((value) => typeof value === "string") ||
    !Array.isArray(runtimeEntries) ||
    !runtimeEntries.every((value) => typeof value === "string")
  ) {
    return null;
  }
  return {
    featureId,
    entry,
    types,
    abiVersion,
    requiresFeatures,
    runtimeEntries,
  };
}

function pickExternalFeatureExport(
  moduleExports: unknown,
  expectedFeatureId: string,
): AnyFeatureModule | null {
  if (isFeatureModuleCandidate(moduleExports) && moduleExports.id === expectedFeatureId) {
    return moduleExports;
  }
  if (isRecord(moduleExports)) {
    if (
      isFeatureModuleCandidate(moduleExports.default) &&
      moduleExports.default.id === expectedFeatureId
    ) {
      return moduleExports.default;
    }
    for (const value of Object.values(moduleExports)) {
      if (isFeatureModuleCandidate(value) && value.id === expectedFeatureId) {
        return value;
      }
    }
  }
  return null;
}

export function loadExternalFeatureDescriptors(params: {
  entry: string;
  builtInFeatureIds: Set<string>;
}): {
  descriptors: ExternalFeatureDescriptor[];
  typeRoots: string[];
  errors: string[];
} {
  const errors: string[] = [];
  const projectRoot =
    findPackageRoot(params.entry) ??
    findPackageRoot(process.cwd()) ??
    process.cwd();
  const packageJson = resolve(projectRoot, "package.json");
  // Um arquivo solto, sem projeto em volta: nao ha dependencia que traga feature.
  if (!existsSync(packageJson)) return { descriptors: [], typeRoots: [], errors };
  const projectPkg = readJson<ProjectPackageJson>(packageJson);
  if (!projectPkg) {
    return {
      descriptors: [],
      typeRoots: [],
      errors: [
        `[compile] [feature] package.json inválido em ${projectRoot}`,
      ],
    };
  }

  const workspaceByName = collectWorkspacePackages(projectRoot);
  const depNames = new Set<string>([
    ...Object.keys(projectPkg.dependencies ?? {}),
    ...Object.keys(projectPkg.devDependencies ?? {}),
  ]);
  const orderedDeps = [...depNames].sort();
  const require = createRequire(import.meta.url);

  const descriptors: ExternalFeatureDescriptor[] = [];
  const byFeatureId = new Map<string, string>();
  const typeRoots: string[] = [];

  const candidates: Array<[string, string]> = [];
  for (const dep of orderedDeps) {
    const packageRoot = resolveDependencyPackageRoot(projectRoot, workspaceByName, dep);
    if (packageRoot) candidates.push([dep, packageRoot]);
  }
  for (const [dep, packageRoot] of candidates) {
    const meta = readNativeCompilerMeta(packageRoot);
    if (!meta) continue;
    if (!meta.featureId.startsWith("native:")) continue;

    if (meta.abiVersion !== EXTERNAL_FEATURE_ABI_VERSION) {
      errors.push(
        `[compile] [feature] abiVersion incompatível em ${dep}: esperado ${EXTERNAL_FEATURE_ABI_VERSION}, recebido ${meta.abiVersion}`,
      );
      continue;
    }

    if (params.builtInFeatureIds.has(meta.featureId)) {
      errors.push(
        `[compile] [feature] conflito de featureId ${meta.featureId}: já existe no core (${dep})`,
      );
      continue;
    }

    const previousPackage = byFeatureId.get(meta.featureId);
    if (previousPackage) {
      errors.push(
        `[compile] [feature] featureId duplicado ${meta.featureId}: ${previousPackage} e ${dep}`,
      );
      continue;
    }

    const entryPath = resolve(packageRoot, meta.entry);
    const typesPath = resolve(packageRoot, meta.types);
    if (!existsSync(entryPath)) {
      errors.push(
        `[compile] [feature] entry da feature ausente: ${dep} -> ${meta.entry}`,
      );
      continue;
    }
    if (!existsSync(typesPath)) {
      errors.push(
        `[compile] [feature] types da feature ausentes: ${dep} -> ${meta.types}`,
      );
      continue;
    }

    let loaded: unknown;
    try {
      loaded = require(entryPath);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      errors.push(
        `[compile] [feature] falha carregando ${dep} (${entryPath}): ${detail}`,
      );
      continue;
    }

    const feature = pickExternalFeatureExport(loaded, meta.featureId);
    if (!feature) {
      errors.push(
        `[compile] [feature] entry ${dep} não exporta FeatureModule válido para ${meta.featureId}`,
      );
      continue;
    }

    byFeatureId.set(meta.featureId, dep);
    descriptors.push({
      packageName: dep,
      packageRoot,
      featureId: meta.featureId,
      feature,
      rootDir: packageRoot,
      requiresFeatures: meta.requiresFeatures,
      runtimeEntries: meta.runtimeEntries.map((entry) => resolve(packageRoot, entry)),
      source: "external",
      typesPath,
    });
    typeRoots.push(typesPath);
  }

  descriptors.sort((a, b) => a.featureId.localeCompare(b.featureId));
  typeRoots.sort((a, b) => a.localeCompare(b));
  return { descriptors, typeRoots, errors };
}

export function collectImportedNativeModules(
  sourceFiles: readonly ts.SourceFile[],
): Set<string> {
  const nativeModules = new Set<string>();
  for (const sourceFile of sourceFiles) {
    if (sourceFile.isDeclarationFile) continue;
    ts.forEachChild(sourceFile, (node) => {
      if (!ts.isImportDeclaration(node)) return;
      if (!ts.isStringLiteral(node.moduleSpecifier)) return;
      const moduleName = node.moduleSpecifier.text;
      if (!moduleName.startsWith("native:")) return;
      nativeModules.add(moduleName);
    });
  }
  return nativeModules;
}
