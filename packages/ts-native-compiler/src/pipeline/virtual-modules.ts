/**
 * Descoberta generica de provedores de modulos virtuais de aplicacao.
 *
 * O compilador nao conhece nenhum framework: ele apenas descobre pacotes que
 * declaram `nativeCompiler.virtualModuleProvider` no package.json, carrega o
 * modulo e pede a lista de modulos virtuais. Quem sabe o que e um bridge de
 * app, um host de plataforma ou uma ABI JNI sintetica e o pacote provedor.
 *
 * Mesmo mecanismo de descoberta das features externas (`external-features.ts`).
 */
import { appendFileSync, existsSync } from "fs";
import { resolve } from "path";
import { createRequire } from "module";
import ts from "typescript";
import {
  collectWorkspacePackages,
  findPackageRoot,
  readJson,
  resolveDependencyPackageRoot,
  type ProjectPackageJson,
} from "./external-features.ts";
import { isTsxSourceFile, readTsxRuntimeBindings, sourceFileContainsJsx } from "./tsx.ts";

const VIRTUAL_MODULE_ABI_VERSION = 1;

/** Valvula de escape da trava de provedor ausente (JSX com factory propria). */
const ALLOW_NO_PROVIDER_ENV = "NTSC_ALLOW_NO_PROVIDER";

/**
 * Modulo virtual declarativo produzido por um provedor.
 *
 * - `excludeFromJniMetadata`: o modulo nao participa da coleta de metadata JNI
 *   do source do usuario.
 * - `providesSyntheticJniHost`: o modulo instala um host JNI sintetico, que nao
 *   pode coexistir com ABI JNI declarada no source do usuario.
 */
export interface VirtualModule {
  virtualPath: string;
  source: string;
  excludeFromJniMetadata?: boolean;
  providesSyntheticJniHost?: boolean;
}

export interface VirtualModuleContext {
  entryPath: string;
  compilerOptions: Record<string, unknown>;
  projectRoot: string;
  artifactMode?: "executable" | "shared";
  platform?: string;
  format?: string;
  /** Only for a program that is changed while it runs (`live/session.ts`): how it finds who changes it. No other has it. */
  live?: { readonly channel: string };
}

interface VirtualModuleProviderMeta {
  virtualModuleProvider: string;
  virtualModuleAbiVersion: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

function readProviderMeta(packageRoot: string): VirtualModuleProviderMeta | null {
  const pkg = readJson<Record<string, unknown>>(resolve(packageRoot, "package.json"));
  if (!pkg) return null;
  const nativeCompiler = pkg.nativeCompiler;
  if (!isRecord(nativeCompiler)) return null;
  const provider = nativeCompiler.virtualModuleProvider;
  if (typeof provider !== "string") return null;
  const abiVersion = nativeCompiler.virtualModuleAbiVersion;
  return {
    virtualModuleProvider: provider,
    virtualModuleAbiVersion: typeof abiVersion === "number" ? abiVersion : 0,
  };
}

function isVirtualModule(value: unknown): value is VirtualModule {
  if (!isRecord(value)) return false;
  return typeof value.virtualPath === "string" && typeof value.source === "string";
}

type CreateVirtualModules = (context: VirtualModuleContext) => unknown;

function pickProviderExport(moduleExports: unknown): CreateVirtualModules | null {
  if (isRecord(moduleExports)) {
    const direct = moduleExports.createVirtualModules;
    if (typeof direct === "function") return direct as CreateVirtualModules;
    const fallback = moduleExports.default;
    if (isRecord(fallback) && typeof fallback.createVirtualModules === "function") {
      return fallback.createVirtualModules as CreateVirtualModules;
    }
  }
  return null;
}

export interface LoadVirtualModulesResult {
  modules: VirtualModule[];
  errors: string[];
  /** package.json consultado para descobrir provedores (null = nenhum achado). */
  packageJsonPath: string | null;
  /** Pacotes que declararam `nativeCompiler.virtualModuleProvider`. */
  providers: string[];
}

/**
 * Carrega os modulos virtuais de todos os provedores declarados nas
 * dependencias do projeto, em ordem deterministica por nome de pacote.
 */
export function loadVirtualModules(params: {
  context: VirtualModuleContext;
}): LoadVirtualModulesResult {
  const errors: string[] = [];
  const modules: VirtualModule[] = [];
  const providers: string[] = [];

  const projectRoot =
    findPackageRoot(params.context.entryPath) ??
    findPackageRoot(process.cwd()) ??
    process.cwd();
  const packageJsonPath = resolve(projectRoot, "package.json");
  const projectPkg = readJson<ProjectPackageJson>(packageJsonPath);
  if (!projectPkg) {
    return { modules, errors, packageJsonPath: null, providers };
  }

  const workspaceByName = collectWorkspacePackages(projectRoot);
  const depNames = new Set<string>([
    ...Object.keys(projectPkg.dependencies ?? {}),
    ...Object.keys(projectPkg.devDependencies ?? {}),
  ]);
  const require = createRequire(import.meta.url);

  for (const dep of [...depNames].sort()) {
    const packageRoot = resolveDependencyPackageRoot(projectRoot, workspaceByName, dep);
    if (!packageRoot) continue;
    const meta = readProviderMeta(packageRoot);
    if (!meta) continue;
    providers.push(dep);

    if (meta.virtualModuleAbiVersion !== VIRTUAL_MODULE_ABI_VERSION) {
      errors.push(
        `[compile] [virtual-module] abiVersion incompativel em ${dep}: esperado ${VIRTUAL_MODULE_ABI_VERSION}, recebido ${meta.virtualModuleAbiVersion}`,
      );
      continue;
    }

    const entryPath = resolve(packageRoot, meta.virtualModuleProvider);
    if (!existsSync(entryPath)) {
      errors.push(
        `[compile] [virtual-module] provider ausente: ${dep} -> ${meta.virtualModuleProvider}`,
      );
      continue;
    }

    let loaded: unknown;
    try {
      loaded = require(entryPath);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      errors.push(`[compile] [virtual-module] falha carregando ${dep} (${entryPath}): ${detail}`);
      continue;
    }

    const create = pickProviderExport(loaded);
    if (!create) {
      errors.push(
        `[compile] [virtual-module] ${dep} nao exporta createVirtualModules`,
      );
      continue;
    }

    let produced: unknown;
    try {
      produced = create(params.context);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      errors.push(`[compile] [virtual-module] provider ${dep} falhou: ${detail}`);
      continue;
    }

    if (!Array.isArray(produced)) {
      errors.push(`[compile] [virtual-module] ${dep} nao retornou lista de modulos`);
      continue;
    }

    for (const entry of produced) {
      if (!isVirtualModule(entry)) {
        errors.push(`[compile] [virtual-module] ${dep} retornou modulo invalido`);
        continue;
      }
      modules.push(entry);
    }
  }

  return { modules, errors, packageJsonPath, providers };
}

function importedSpecifiers(sourceFile: ts.SourceFile): string[] {
  const out: string[] = [];
  for (const stmt of sourceFile.statements) {
    if (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) {
      const specifier = stmt.moduleSpecifier;
      if (specifier && ts.isStringLiteral(specifier)) out.push(specifier.text);
    }
  }
  return out;
}

function isRelativeSpecifier(specifier: string): boolean {
  return specifier.startsWith(".") || specifier.startsWith("/");
}

/** Primeiro import de CSS do programa, ou null. */
function findCssImport(
  program: ts.Program,
): { file: string; specifier: string } | null {
  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    for (const specifier of importedSpecifiers(sourceFile)) {
      if (specifier.endsWith(".css")) {
        return { file: sourceFile.fileName, specifier };
      }
    }
  }
  return null;
}

/**
 * Trava: app de UI sem NENHUM provedor de modulos virtuais.
 *
 * Sem provedor nenhum bridge de app entra no programa. Uma entrada JSX que so
 * exporta componentes vira um binario de runtime puro: `Built:` impresso, exit
 * 0, e nada na tela. O buraco e silencioso porque o compilador nao tem como
 * saber, sozinho, que aquele `.tsx` era um app.
 *
 * O sinal de "isto e um app que precisa de provedor" e um destes:
 *  - algum arquivo do programa importa um `.css` (so um provedor consome CSS);
 *  - a entrada e `.tsx`/`.jsx` com JSX cujo runtime vem de um pacote (nao de um
 *    caminho relativo). Runtime JSX relativo = factory propria, que nao precisa
 *    de provedor nenhum — e o caso do exemplo de JSX sem framework.
 *
 * `NTSC_ALLOW_NO_PROVIDER=1` desliga a trava.
 */
export function collectMissingVirtualModuleProviderErrors(params: {
  entryPath: string;
  providers: string[];
  packageJsonPath: string | null;
  program: ts.Program;
  env?: Record<string, string | undefined>;
}): string[] {
  if (params.providers.length > 0) return [];
  const env = params.env ?? process.env;
  const allow = env[ALLOW_NO_PROVIDER_ENV];
  if (allow !== undefined && allow !== "" && allow !== "0") return [];

  const entrySourceFile = params.program.getSourceFile(params.entryPath);
  const cssImport = findCssImport(params.program);

  let reason: string | null = null;
  if (cssImport) {
    reason = `o arquivo ${cssImport.file} importa "${cssImport.specifier}"`;
  } else if (
    entrySourceFile &&
    (isTsxSourceFile(entrySourceFile) || entrySourceFile.fileName.endsWith(".jsx")) &&
    sourceFileContainsJsx(entrySourceFile)
  ) {
    const runtime = readTsxRuntimeBindings(entrySourceFile).moduleSpecifier;
    if (runtime && !isRelativeSpecifier(runtime)) {
      reason = `a entrada usa JSX com runtime importado de "${runtime}"`;
    }
  }
  if (!reason) return [];

  const trapLog = env.NTSC_TRAP_LOG;
  if (trapLog) {
    appendFileSync(trapLog, `TRAP ${params.entryPath} :: ${reason}\n`);
  }

  const consulted =
    params.packageJsonPath ??
    `(nenhum package.json encontrado a partir de ${params.entryPath})`;

  return [
    [
      `[compile] [virtual-module] nenhum provedor de modulos virtuais foi descoberto, mas ${reason}.`,
      `  package.json consultado: ${consulted}`,
      "  Nenhuma dependencia declarada nele expoe `nativeCompiler.virtualModuleProvider`,",
      "  entao nenhum bridge de app entra no programa: o binario sai so com runtime e nao",
      "  desenha nada na tela, sem erro nenhum.",
      "  Declare em `dependencies` desse package.json um pacote provedor de modulos virtuais,",
      "  por exemplo o pacote de UI que voce usa.",
      `  JSX com factory propria, sem provedor: ${ALLOW_NO_PROVIDER_ENV}=1 desliga esta trava.`,
    ].join("\n"),
  ];
}
