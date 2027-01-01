import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "fs";
import { dirname, resolve } from "path";
import ts from "typescript";
import { isCssModulePath, virtualCssModuleSource } from "./css-modules.ts";
import { createJsxRuntimeImporter } from "./jsx-runtime-import.ts";
import { withSharedLibSourceFiles } from "./lib-source-cache.ts";
import { createGlobalImporter, writtenGlobal } from "./package-globals.ts";

interface ProjectPackageJson {
  name?: string;
  main?: string;
  module?: string;
  types?: string;
  exports?: unknown;
  workspaces?: string[];
  repository?: string | { url?: string };
  homepage?: string;
  nativeCompiler?: { jsxReactiveChildren?: Record<string, unknown>; jsxComponentCall?: Record<string, unknown> };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function normalizePackageSpecifier(specifier: string): {
  packageName: string;
  subpath: string;
} | null {
  if (specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("native:")) {
    return null;
  }
  const parts = specifier.split("/");
  if (specifier.startsWith("@")) {
    if (parts.length < 2) return null;
    return {
      packageName: `${parts[0]}/${parts[1]}`,
      subpath: parts.slice(2).join("/"),
    };
  }
  return {
    packageName: parts[0] ?? specifier,
    subpath: parts.slice(1).join("/"),
  };
}

/** The package an import names, or undefined for a file and for `native:`. */
export function packageNameOf(specifier: string): string | undefined {
  return normalizePackageSpecifier(specifier)?.packageName;
}

/** The package whose installed folder has `path`, or undefined for a file of the project. */
export function nodeModulesPackageOf(path: string): string | undefined {
  const [, inside] = /^.*\/node_modules\/(.+)$/.exec(path.replaceAll("\\", "/")) ?? [];
  return inside === undefined ? undefined : packageNameOf(inside);
}

/** The folder where the project keeps its own packages, as its `workspaces` say it. */
export function workspaceFolder(projectRoot: string): string | undefined {
  return readJson<ProjectPackageJson>(resolve(projectRoot, "package.json"))?.workspaces?.find((pattern) => pattern.endsWith("/*"))?.slice(0, -2);
}

/** Where the source of an installed package is, as its `package.json` says it. */
export function readPackageSource(packageName: string, fromFile: string): string | undefined {
  const root = installedPackageRoot(packageName, fromFile);
  const pkg = root === undefined ? null : readJson<ProjectPackageJson>(resolve(root, "package.json"));
  const url = typeof pkg?.repository === "string" ? pkg.repository : pkg?.repository?.url;
  return url?.replace(/^git\+/, "").replace(/\.git$/, "") ?? pkg?.homepage;
}

function installedPackageRoot(packageName: string, fromFile: string): string | undefined {
  for (let dir = dirname(resolve(fromFile)); ; dir = dirname(dir)) {
    const candidate = resolve(dir, "node_modules", packageName);
    if (existsSync(resolve(candidate, "package.json"))) return candidate;
    if (dir === dirname(dir)) return undefined;
  }
}

function extractExportTarget(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (!isRecord(value)) return null;
  const preferredKeys = ["bun", "import", "default", "types"];
  for (const key of preferredKeys) {
    const candidate = value[key];
    if (typeof candidate === "string") return candidate;
  }
  return null;
}

function resolveCandidateFile(
  basePath: string,
  options?: {
    suffixes?: readonly string[];
    fileExists?: (path: string) => boolean;
    directoryExists?: (path: string) => boolean;
  },
): string | null {
  const fileExists = options?.fileExists ?? existsSync;
  const directoryExists = options?.directoryExists ?? isDirectory;
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.mts`,
    `${basePath}.js`,
    `${basePath}.jsx`,
    `${basePath}.css`,
    `${basePath}.d.ts`,
    resolve(basePath, "index.ts"),
    resolve(basePath, "index.tsx"),
    resolve(basePath, "index.mts"),
    resolve(basePath, "index.js"),
    resolve(basePath, "index.css"),
    resolve(basePath, "index.d.ts"),
  ];

  const suffixedCandidates = candidates.flatMap((candidate) => {
    const extension = candidate.match(/\.(?:d\.ts|tsx?|mts|jsx?)$/)?.[0];
    if (!extension) return [candidate];
    return (options?.suffixes ?? [""]).map((suffix) => `${candidate.slice(0, -extension.length)}${suffix}${extension}`);
  });
  for (const candidate of suffixedCandidates) {
    if (!fileExists(candidate)) continue;
    if (directoryExists(candidate)) continue;
    return candidate;
  }
  return null;
}

function resolvePackageEntry(
  packageRoot: string,
  subpath: string,
  suffixes?: readonly string[],
): string | null {
  const pkg = readJson<ProjectPackageJson>(resolve(packageRoot, "package.json"));
  if (!pkg) return null;

  const exportKey = subpath.length === 0 ? "." : `./${subpath}`;
  const exportsField = pkg.exports;
  let exportTarget: string | null = null;
  if (typeof exportsField === "string" && exportKey === ".") {
    exportTarget = exportsField;
  } else if (isRecord(exportsField)) {
    exportTarget = extractExportTarget(exportsField[exportKey]);
    if (!exportTarget && exportKey === ".") {
      exportTarget = extractExportTarget(exportsField);
    }
  }

  const directCandidates: string[] = [];
  if (exportTarget) {
    directCandidates.push(resolve(packageRoot, exportTarget));
  }
  if (subpath.length === 0) {
    if (typeof pkg.module === "string") directCandidates.push(resolve(packageRoot, pkg.module));
    if (typeof pkg.main === "string") directCandidates.push(resolve(packageRoot, pkg.main));
    directCandidates.push(resolve(packageRoot, "src/index.ts"));
    directCandidates.push(resolve(packageRoot, "index.ts"));
  } else {
    directCandidates.push(resolve(packageRoot, subpath));
    directCandidates.push(resolve(packageRoot, `${subpath}.ts`));
    directCandidates.push(resolve(packageRoot, `${subpath}.tsx`));
    directCandidates.push(resolve(packageRoot, "src", subpath));
    directCandidates.push(resolve(packageRoot, "src", `${subpath}.ts`));
    directCandidates.push(resolve(packageRoot, "src", `${subpath}.tsx`));
  }

  for (const candidate of directCandidates) {
    const resolved = resolveCandidateFile(candidate, { suffixes });
    if (resolved) return resolved;
  }

  if (subpath.length === 0 && typeof pkg.types === "string") {
    return resolveCandidateFile(resolve(packageRoot, pkg.types), { suffixes });
  }

  return null;
}

export function findProjectRoot(fromPath: string): string | null {
  let current = resolve(fromPath);
  if (!existsSync(current) || !isDirectory(current)) {
    current = dirname(current);
  }
  let nearestPackageRoot: string | null = null;
  while (true) {
    const candidate = resolve(current, "package.json");
    if (existsSync(candidate)) {
      const pkg = readJson<ProjectPackageJson>(candidate);
      if (pkg?.workspaces && pkg.workspaces.length > 0) {
        return current;
      }
      if (!nearestPackageRoot) {
        nearestPackageRoot = current;
      }
    }
    const parent = dirname(current);
    if (parent === current) return nearestPackageRoot;
    current = parent;
  }
}

function collectWorkspacePackagesAt(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const pkg = readJson<ProjectPackageJson>(resolve(root, "package.json"));
  const patterns = pkg?.workspaces ?? [];
  for (const pattern of patterns) {
    if (typeof pattern !== "string" || !pattern.endsWith("/*")) continue;
    const dir = resolve(root, pattern.slice(0, -2));
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      // A link to a package counts too, and each one is known by where it really is: by two paths it would be two packages.
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const candidate = resolve(dir, entry.name, "package.json");
      if (!existsSync(candidate)) continue;
      const childPkg = readJson<ProjectPackageJson>(candidate);
      if (!childPkg?.name) continue;
      out.set(childPkg.name, realPathOf(resolve(dir, entry.name)));
    }
  }
  return out;
}

function realPathOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/**
 * Raiz do checkout do compilador que está executando: este arquivo mora em
 * `packages/ts-native-compiler/src/pipeline`, quatro níveis abaixo da raiz. O realpath é
 * obrigatório — o CLI costuma ser alcançado por um symlink em `node_modules`.
 */
const COMPILER_WORKSPACE_ROOT = realPathOf(resolve(import.meta.dir, "../../../.."));

let compilerWorkspaceCache: Map<string, string> | null = null;

/**
 * Pacotes do workspace do PRÓPRIO compilador, por nome, em caminho REAL.
 *
 * São o fallback de resolução para projetos externos. Quem instala o compilador
 * com `link:` ganha só um symlink do compilador em `node_modules`; os pacotes do
 * workspace dele NÃO viram entradas de `node_modules` (o bun só materializa os
 * workspaces da raiz que ele mesmo instalou). Sem esse fallback o projeto é
 * obrigado a declarar `workspaces` apontando para dentro do checkout do
 * compilador — um vazamento de detalhe interno para todo projeto externo.
 *
 * O caminho precisa ser o real, nunca o do symlink: resolver pelo link dá duas
 * identidades ao mesmo módulo (caminho do link × caminho real) e o programa
 * passa a ter dois exemplares de cada declaração.
 */
export function compilerWorkspacePackages(): Map<string, string> {
  if (!compilerWorkspaceCache) {
    compilerWorkspaceCache = collectWorkspacePackagesAt(COMPILER_WORKSPACE_ROOT);
  }
  return compilerWorkspaceCache;
}

/**
 * Pacotes visíveis por nome para um projeto: os do workspace do compilador
 * (fallback) sobrescritos pelos do projeto (que vencem em colisão de nome).
 * Quando `projectRoot` já é o próprio compilador, os dois lados são o mesmo
 * mapa e nada muda.
 */
export function collectWorkspacePackages(projectRoot: string): Map<string, string> {
  const out = new Map(compilerWorkspacePackages());
  for (const [name, packageRoot] of collectWorkspacePackagesAt(projectRoot)) {
    out.set(name, packageRoot);
  }
  return out;
}

/** Where a package is for a file: the installed one, or one of the workspace. */
function packageRootFrom(packageName: string, fromFile: string): string | undefined {
  const installed = installedPackageRoot(packageName, fromFile);
  if (installed !== undefined) return realPathOf(installed);
  const project = findProjectRoot(fromFile);
  return (project ? collectWorkspacePackages(project) : compilerWorkspacePackages()).get(packageName);
}

// The JSX options a package declares for one of its public paths.
function jsxOption(specifier: string, fromFile: string, option: "jsxReactiveChildren" | "jsxComponentCall"): unknown {
  const ref = normalizePackageSpecifier(specifier), root = ref && packageRootFrom(ref.packageName, fromFile);
  if (!ref || !root) return undefined;
  const pkg = readJson<ProjectPackageJson>(resolve(root, "package.json"));
  return pkg?.nativeCompiler?.[option]?.[ref.subpath ? "./" + ref.subpath : "."];
}

export function reactiveChildExports(specifier: string, fromFile: string): readonly string[] {
  const names = jsxOption(specifier, fromFile, "jsxReactiveChildren");
  return Array.isArray(names) ? names.filter(name => typeof name === "string") : [];
}

// The export of a JSX runtime that gets a component and its props in place of a direct call.
export function componentCallExport(specifier: string, fromFile: string): string | undefined {
  const name = jsxOption(specifier, fromFile, "jsxComponentCall");
  return typeof name === "string" ? name : undefined;
}

function detectExtension(path: string): ts.Extension {
  if (path.endsWith(".tsx")) return ts.Extension.Tsx;
  if (path.endsWith(".d.ts")) return ts.Extension.Dts;
  if (path.endsWith(".mts")) return ts.Extension.Mts;
  if (path.endsWith(".cts")) return ts.Extension.Cts;
  if (path.endsWith(".jsx")) return ts.Extension.Jsx;
  if (path.endsWith(".js")) return ts.Extension.Js;
  if (path.endsWith(".json")) return ts.Extension.Json;
  return ts.Extension.Ts;
}

interface ModuleRequest {
  moduleName: string;
  containingFile: string;
  compilerOptions: ts.CompilerOptions;
  resolutionHost: ts.ModuleResolutionHost;
  projectRoot: string;
  workspaceByName?: Map<string, string>;
}

/** The package by its name, among those of the project's workspace (`of: "project"`), or of the compiler's too. */
function resolveWorkspacePackage(params: ModuleRequest, of: "project" | "any"): ts.ResolvedModuleFull | undefined {
  const packageRef = normalizePackageSpecifier(params.moduleName);
  if (!packageRef) return undefined;

  const workspaceByName =
    params.workspaceByName ?? collectWorkspacePackages(params.projectRoot);
  const packageRoot = workspaceByName.get(packageRef.packageName);
  if (!packageRoot || (of === "project" && packageRoot === compilerWorkspacePackages().get(packageRef.packageName))) return undefined;

  const resolvedPath = resolvePackageEntry(packageRoot, packageRef.subpath, params.compilerOptions.moduleSuffixes);
  if (!resolvedPath) return undefined;

  return {
    resolvedFileName: resolvedPath,
    extension: detectExtension(resolvedPath),
    isExternalLibraryImport: false,
  };
}

export function resolveCompilerModule(params: ModuleRequest): ts.ResolvedModuleFull | undefined {
  const resolved = ts.resolveModuleName(
    params.moduleName,
    params.containingFile,
    params.compilerOptions,
    params.resolutionHost,
  ).resolvedModule;
  // A package of the project takes the place of an installed one of the same name, as a package manager would link it.
  const installed = resolved && nodeModulesPackageOf(resolved.resolvedFileName);
  const fork = installed === undefined || installed !== packageNameOf(params.moduleName) ? undefined : resolveWorkspacePackage(params, "project");
  if (fork) return fork;
  if (resolved) {
    const platformFile = resolveCandidateFile(resolved.resolvedFileName, {
      suffixes: params.compilerOptions.moduleSuffixes,
      fileExists: (path) => params.resolutionHost.fileExists(path),
      directoryExists: (path) => params.resolutionHost.directoryExists?.(path) ?? false,
    });
    return platformFile ? { ...resolved, resolvedFileName: platformFile, extension: detectExtension(platformFile) } : resolved;
  }

  if (params.moduleName.startsWith(".") || params.moduleName.startsWith("/")) {
    const relativeBase = params.moduleName.startsWith("/")
      ? params.moduleName
      : resolve(dirname(params.containingFile), params.moduleName);
    const relativeResolved = resolveCandidateFile(relativeBase, {
      suffixes: params.compilerOptions.moduleSuffixes,
      fileExists: (path) => params.resolutionHost.fileExists(path),
      directoryExists: (path) => params.resolutionHost.directoryExists?.(path) ?? false,
    });
    if (relativeResolved) {
      return {
        resolvedFileName: relativeResolved,
        extension: detectExtension(relativeResolved),
        isExternalLibraryImport: false,
      };
    }
  }

  return resolveWorkspacePackage(params, "any") ?? installedStylesheet(params);
}

/** `@shop/parts/style.css` of an installed package: TypeScript finds code only, so the `package.json` of the package is read here. */
function installedStylesheet(params: ModuleRequest): ts.ResolvedModuleFull | undefined {
  const ref = isCssModulePath(params.moduleName) ? normalizePackageSpecifier(params.moduleName) : null;
  const root = ref ? installedPackageRoot(ref.packageName, params.containingFile) : undefined;
  const path = ref && root ? resolvePackageEntry(realPathOf(root), ref.subpath) : null;
  return path === null ? undefined : { resolvedFileName: path, extension: detectExtension(path), isExternalLibraryImport: true };
}

/** What a file does not import by itself and the compiler does for it: the globals that a package gives, and the runtime of the JSX. One per compilation. */
export function createImplicitImporter(readFile: (path: string) => string | undefined): (source: ts.SourceFile) => ts.SourceFile {
  const withGlobals = createGlobalImporter(readFile, packageRootFrom), withJsxRuntime = createJsxRuntimeImporter(readFile);
  return (source) => withJsxRuntime(withGlobals(source));
}

export function createWorkspaceAwareCompilerHost(params: {
  compilerOptions: ts.CompilerOptions;
  projectRoot: string;
  virtualFiles?: Map<string, string>;
  /** The file of a module that is written for the program (`system-modules.ts`). */
  systemModulePath?: (specifier: string, containingFile: string) => string | undefined;
}): ts.CompilerHost {
  const host = withSharedLibSourceFiles(ts.createCompilerHost(params.compilerOptions, true), params.compilerOptions);
  const hostFileExists = host.fileExists.bind(host);
  const hostReadFile = host.readFile.bind(host);
  const hostGetSourceFile = host.getSourceFile.bind(host);
  const withImports = createImplicitImporter(hostReadFile);
  const virtualFiles = new Map<string, string>();
  if (params.virtualFiles) {
    for (const [path, source] of params.virtualFiles) {
      virtualFiles.set(ts.sys.resolvePath(path), source);
    }
  }

  function getVirtualSource(fileName: string): string | undefined {
    const normalized = ts.sys.resolvePath(fileName);
    const virtual = virtualFiles.get(normalized);
    if (virtual !== undefined) return virtual;
    if (isCssModulePath(normalized) && hostFileExists(normalized)) {
      return virtualCssModuleSource();
    }
    return writtenGlobal(normalized, hostReadFile);
  }

  host.fileExists = (fileName: string): boolean => {
    const normalized = ts.sys.resolvePath(fileName);
    return virtualFiles.has(normalized) || hostFileExists(fileName) || writtenGlobal(normalized, hostReadFile) !== undefined;
  };
  host.readFile = (fileName: string): string | undefined => {
    const virtual = getVirtualSource(fileName);
    if (virtual !== undefined) return virtual;
    return hostReadFile(fileName);
  };
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreateNewSourceFile) => {
    const virtual = getVirtualSource(fileName);
    if (virtual !== undefined) {
      return ts.createSourceFile(fileName, virtual, languageVersion, true);
    }
    const source = hostGetSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile);
    return source && withImports(source);
  };
  const resolutionHost: ts.ModuleResolutionHost = {
    fileExists: host.fileExists.bind(host),
    readFile: host.readFile.bind(host),
    directoryExists: host.directoryExists?.bind(host),
    getCurrentDirectory: host.getCurrentDirectory.bind(host),
    getDirectories: host.getDirectories?.bind(host),
    realpath: host.realpath?.bind(host),
    useCaseSensitiveFileNames: () => host.useCaseSensitiveFileNames(),
  };
  // Whoever resolves the modules has to give this one too: without it each file asks the disk again for the package.json above it.
  const resolutions = ts.createModuleResolutionCache(host.getCurrentDirectory(), host.getCanonicalFileName.bind(host), params.compilerOptions);
  host.getModuleResolutionCache = () => resolutions;
  const workspaceByName = collectWorkspacePackages(params.projectRoot);
  const systemModule = (specifier: string, containingFile: string): ts.ResolvedModuleFull | undefined => {
    const path = params.systemModulePath?.(specifier, containingFile);
    return path === undefined ? undefined : { resolvedFileName: path, extension: ts.Extension.Ts, isExternalLibraryImport: false };
  };

  host.resolveModuleNames = (
    moduleNames,
    containingFile,
  ): Array<ts.ResolvedModule | undefined> =>
    moduleNames.map((moduleName) =>
      systemModule(moduleName, containingFile) ?? resolveCompilerModule({
        moduleName,
        containingFile,
        compilerOptions: params.compilerOptions,
        resolutionHost,
        projectRoot: params.projectRoot,
        workspaceByName,
      }),
    );
  host.resolveModuleNameLiterals = (
    moduleLiterals,
    containingFile,
  ): ts.ResolvedModuleWithFailedLookupLocations[] =>
    moduleLiterals.map((moduleLiteral) => ({
      resolvedModule: systemModule(moduleLiteral.text, containingFile) ?? resolveCompilerModule({
        moduleName: moduleLiteral.text,
        containingFile,
        compilerOptions: params.compilerOptions,
        resolutionHost,
        projectRoot: params.projectRoot,
        workspaceByName,
      }),
    }));

  return host;
}
