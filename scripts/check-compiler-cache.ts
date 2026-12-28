/**
 * Cache persistente do check-compiler (v2).
 *
 * Matriz (um resultado por fixture): a chave é o estado de TUDO que a própria
 * compilação leu, sondou ou listou, medido pelo rastreador de
 * `scripts/build-cache/` (módulos do compilador, fixture e imports, provider,
 * libs do TypeScript, entradas do clang), mais harness, variáveis NTSC_*, Bun,
 * clang e SDK. Editar documentação, memória do agente, outro pacote ou outro
 * fixture não invalida nada; editar o compilador invalida o que o carrega.
 *
 * Etapas inteiras (`ai`, `unit`, `cli-unit`): hash dos arquivos relevantes do
 * repositório, sem `documentation/agents/` (a memória do agente muda o tempo
 * todo e não é entrada de teste).
 *
 * Armazém: um SQLite com teto (`NTSC_CHECK_COMPILER_CACHE_MAX_MB`, padrão 256)
 * e descarte LRU. Asm e binário NÃO são guardados (a v1 juntou 91 GB em 19 h
 * sem ler nenhum).
 */
import { spawnSync } from "child_process";
import { createHash } from "crypto";
import { existsSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from "fs";
import { release, tmpdir } from "os";
import { basename, dirname, isAbsolute, join, resolve } from "path";
import { DepStates, depsFromTrace, readBuildTrace, readBuildTraceTree, type Dep } from "../packages/ts-native-compiler/src/reuse/deps.ts";
import { openBuildCacheStore, removeStoreFiles, storeFileBytes, type BuildCacheStore } from "./build-cache/store.ts";
import { cacheRoot, scratchFolder, scratchRoot } from "../packages/ts-native-compiler/src/pipeline/cache-root.ts";

export const CHECK_COMPILER_CACHE_VERSION = "v2";

const BUILD_CACHE_DIR = resolve(import.meta.dir, "build-cache");
const TRACER_DIR = resolve(import.meta.dir, "../packages/ts-native-compiler/src/reuse");
const TRACE_PRELOAD = join(TRACER_DIR, "trace-preload.ts");
/** Variantes de lista de dependências guardadas por compilação (ida e volta de branch). */
const MAX_DEP_VARIANTS = 4;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface CheckCompilerCacheStats {
  hits: number;
  misses: number;
  writes: number;
  repoHashMs: number;
  /** Tempo calculando o estado das dependências rastreadas. */
  depsMs: number;
  /** Resultado não gravado: uma dependência mudou durante a compilação. */
  unstable: number;
  /** Resultado não gravado: compilação sem rastreio legível. */
  untraced: number;
  /** Acertos re-executados por sorteio para conferir o cache. */
  audited: number;
  /** Auditorias em que a execução real divergiu do cache (entrada apagada). */
  auditDiverged: number;
  byKind: Record<string, { hits: number; misses: number; writes: number }>;
}

/** Acerto do cache: o valor e a chave, para a auditoria poder apagá-lo. */
export interface CacheHit<T> {
  value: T;
  key: string;
}

/** Saída de uma compilação, para a chave "mesma saída, mesmo resultado". */
export interface CompileOutput {
  tracePath: string;
  asmPath: string;
  outBase: string;
  compileOutput: string;
}

/** Ambiente para rastrear uma árvore de processos (`bun test`). */
export interface TracedStage {
  env: Record<string, string>;
  traceDir: string;
}

/** Como chamar o `bun` que compila para que ele seja rastreado. */
export interface TracedCompile {
  bunArgs: string[];
  env: Record<string, string>;
  tracePath: string;
}

export interface CheckCompilerCache {
  readonly dir: string;
  readonly enabled: boolean;
  readonly verify: boolean;
  readonly stats: CheckCompilerCacheStats;
  buildKey(kind: string, input: unknown): string;
  clear(): void;
  read<T>(kind: string, key: string): T | null;
  write<T>(kind: string, key: string, payload: T): void;
  /** `null` com o cache desligado. As saídas da compilação (`outBase*`) ficam fora das dependências. */
  traceCompile(outBase: string): TracedCompile | null;
  /** Ambiente de um `bun test` rastreado (diretório novo a cada chamada). */
  traceStage(): TracedStage | null;
  lookupTraced<T>(compileInput: unknown, resultInput: unknown): CacheHit<T> | null;
  /**
   * Grava se o rastreio existe (arquivo de uma compilação ou diretório de uma
   * árvore de processos) e nada mudou desde `startedAtMs`; devolve se gravou.
   */
  storeTraced<T>(
    compileInput: unknown,
    resultInput: unknown,
    compile: { tracePath?: string; traceDir?: string; startedAtMs: number },
    payload: T,
  ): boolean;
  /**
   * Chave "mesma saída, mesmo resultado": asm + chamadas a processos filhos
   * (o link), com o caminho de saída normalizado e cada arquivo de entrada
   * pelo conteúdo. Uma edição no compilador que não muda o asm de um fixture
   * dispensa executar o binário de novo. `null` sem rastreio legível.
   */
  outputKey(resultInput: unknown, output: CompileOutput): string | null;
  readOutput<T>(key: string): T | null;
  writeOutput<T>(key: string, payload: T): void;
  forget(kind: string, key: string): void;
  /** Sorteio da auditoria de um acerto da matriz (até `auditEntries` por execução, no máximo 5% por entrada). */
  sampleAudit(entries: number): boolean;
  /** Sorteio da auditoria de uma etapa inteira (1 em 20). */
  sampleStageAudit(): boolean;
  /** Duração da última execução real desta entrada (agendar as lentas primeiro). */
  expectedMs(id: string): number | null;
  recordMs(id: string, ms: number): void;
  /** Poda pelo teto e fecha o armazém; devolve a linha de resumo. */
  finish(): string;
}

interface CacheOptions {
  root: string;
  dir: string;
  enabled: boolean;
  verify: boolean;
  maxBytes: number;
  /** Arquivos que decidem OK/falha a partir da compilação (entram na chave do resultado). */
  harnessFiles: string[];
  /** Acertos da matriz re-executados por execução para conferir o cache (0 desliga). */
  auditEntries: number;
}

export function createCheckCompilerCache(options: CacheOptions): CheckCompilerCache {
  let repoStateHash: string | null = null;
  let bunVersion: string | null = null;
  let compileSalt: Record<string, unknown> | null = null;
  let harnessHash: string | null = null;
  let store: BuildCacheStore | null = null;
  const states = new DepStates(options.root);
  const storeFile = resolve(options.dir, "cache.sqlite");
  const stats: CheckCompilerCacheStats = {
    hits: 0,
    misses: 0,
    writes: 0,
    repoHashMs: 0,
    depsMs: 0,
    unstable: 0,
    untraced: 0,
    audited: 0,
    auditDiverged: 0,
    byKind: {},
  };
  const scratch = [tmpdir()];
  // What the compiler keeps on this machine is made only of what it read besides, and says when it was last used by its date.
  const machine = cacheRoot();
  let auditsLeft = options.auditEntries;

  const repoHash = (): string => {
    if (repoStateHash !== null) return repoStateHash;
    const start = process.hrtime.bigint();
    repoStateHash = computeRepoStateHash(options.root);
    stats.repoHashMs += Number(process.hrtime.bigint() - start) / 1_000_000;
    return repoStateHash;
  };
  const bun = (): string => (bunVersion ??= readCommand(options.root, "bun", ["--version"]));
  const openStore = (): BuildCacheStore => {
    if (store) return store;
    removeLegacyVersions(options.dir);
    store = openBuildCacheStore({ file: storeFile, maxBytes: options.maxBytes, maxAgeMs: MAX_AGE_MS });
    return store;
  };
  const count = (kind: string, field: "hits" | "misses" | "writes"): void => {
    stats[field] += 1;
    statsForKind(stats, kind)[field] += 1;
  };
  const salt = (): Record<string, unknown> =>
    (compileSalt ??= {
      version: CHECK_COMPILER_CACHE_VERSION,
      platform: process.platform,
      arch: process.arch,
      bun: bun(),
      clang: readCommand(options.root, "clang", ["--version"]),
      sdk: process.platform === "darwin" ? readCommand(options.root, "xcrun", ["--show-sdk-version"]) : "",
      os: release(),
      env: compilerEnvironment(),
    });
  const harness = (): string =>
    (harnessHash ??= hashFiles([
      ...options.harnessFiles,
      ...[BUILD_CACHE_DIR, TRACER_DIR].flatMap((folder) =>
        readdirSync(folder)
          .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
          .map((name) => join(folder, name)),
      ),
    ]));
  const manifestKey = (compileInput: unknown): string => sha256(stableStringify({ salt: salt(), compileInput }));
  const resultKey = (mkey: string, digest: string, resultInput: unknown): string =>
    sha256(stableStringify({ mkey, digest, harness: harness(), resultInput }));
  const timed = <T>(fn: () => T): T => {
    const start = process.hrtime.bigint();
    try {
      return fn();
    } finally {
      stats.depsMs += Number(process.hrtime.bigint() - start) / 1_000_000;
    }
  };

  return {
    dir: options.dir,
    enabled: options.enabled,
    verify: options.verify,
    stats,
    buildKey(kind: string, input: unknown): string {
      return sha256(
        stableStringify({
          version: CHECK_COMPILER_CACHE_VERSION,
          kind,
          repoStateHash: repoHash(),
          platform: process.platform,
          arch: process.arch,
          bunVersion: bun(),
          input,
        }),
      );
    },
    clear(): void {
      store?.close();
      store = null;
      removeStoreFiles(storeFile);
      removeLegacyVersions(options.dir);
    },
    read<T>(kind: string, key: string): T | null {
      if (!options.enabled) {
        count(kind, "misses");
        return null;
      }
      const value = openStore().get(kind, key);
      if (value === null) {
        count(kind, "misses");
        return null;
      }
      count(kind, "hits");
      return JSON.parse(value) as T;
    },
    write<T>(kind: string, key: string, payload: T): void {
      if (!options.enabled) return;
      openStore().put(kind, key, JSON.stringify(payload));
      count(kind, "writes");
    },
    traceCompile(outBase: string): TracedCompile | null {
      if (!options.enabled) return null;
      const tracePath = `${outBase}.trace.json`;
      // `--preload=X` com `=`: `--preload X` engole o argumento seguinte
      // (`bun --preload X run a.ts` vira o uso do `bun run`).
      return { bunArgs: [`--preload=${TRACE_PRELOAD}`], env: { NTSC_BUILD_TRACE_OUT: tracePath }, tracePath };
    },
    traceStage(): TracedStage | null {
      if (!options.enabled) return null;
      const traceDir = scratchFolder("ntsc-stage-trace");
      const inherited = process.env.BUN_OPTIONS ? `${process.env.BUN_OPTIONS} ` : "";
      return {
        traceDir,
        env: { BUN_OPTIONS: `${inherited}--preload=${TRACE_PRELOAD}`, NTSC_BUILD_TRACE_DIR: traceDir },
      };
    },
    lookupTraced<T>(compileInput: unknown, resultInput: unknown): CacheHit<T> | null {
      if (!options.enabled) return null;
      const db = openStore();
      const mkey = manifestKey(compileInput);
      for (const variant of db.getByPrefix("deps", `${mkey}:`, MAX_DEP_VARIANTS)) {
        const deps = JSON.parse(variant.value) as Dep[];
        const digest = timed(() => states.digest(deps));
        const key = resultKey(mkey, digest, resultInput);
        const value = db.get("result", key);
        if (value !== null) {
          count("result", "hits");
          return { value: JSON.parse(value) as T, key };
        }
      }
      count("result", "misses");
      return null;
    },
    storeTraced<T>(
      compileInput: unknown,
      resultInput: unknown,
      compile: { tracePath?: string; traceDir?: string; startedAtMs: number },
      payload: T,
    ): boolean {
      if (!options.enabled) return false;
      const trace = compile.traceDir
        ? readBuildTraceTree(compile.traceDir)
        : compile.tracePath
          ? readBuildTrace(compile.tracePath)
          : null;
      if (!trace) {
        stats.untraced += 1;
        return false;
      }
      const ignore = [compile.traceDir ?? dirname(compile.tracePath!), BUILD_CACHE_DIR, TRACER_DIR, machine];
      const traced = depsFromTrace(trace, options.root, ignore, scratch);
      const digest = timed(() =>
        states.stableSince(traced, compile.startedAtMs) ? states.digest(traced.deps) : null,
      );
      if (digest === null) {
        stats.unstable += 1;
        return false;
      }
      const db = openStore();
      const mkey = manifestKey(compileInput);
      const variant = sha256(traced.deps.join("\n")).slice(0, 16);
      db.put("deps", `${mkey}:${variant}`, JSON.stringify(traced.deps));
      count("deps", "writes");
      for (const old of db.getByPrefix("deps", `${mkey}:`, 64).slice(MAX_DEP_VARIANTS)) db.delete("deps", old.key);
      db.put("result", resultKey(mkey, digest, resultInput), JSON.stringify(payload));
      count("result", "writes");
      return true;
    },
    outputKey(resultInput: unknown, output: CompileOutput): string | null {
      if (!options.enabled) return null;
      const trace = readBuildTrace(output.tracePath);
      if (!trace) return null;
      const outs = [...new Set([output.outBase, realpathOr(output.outBase)])];
      const normalize = (text: string): string => outs.reduce((acc, out) => acc.split(out).join("<out>"), text);
      const roots = [...new Set([options.root, realpathOr(options.root)])];
      // O que roda na pasta de trabalho do compilador (montar as partes que faltam no cache) muda de uma vez para outra; o resultado entra pelos
      // objetos, que o link recebe e aqui valem pelo conteúdo.
      const assembling = (cwd: string): boolean => dirname(cwd) === scratchRoot() && /^\d+-assemble-/.test(basename(cwd));
      const spawns = trace.spawns.filter((spawn) => !assembling(spawn.cwd)).map((spawn) => ({
        command: spawn.command,
        args: spawn.args.map((arg) => {
          if (arg.startsWith("-") || arg.includes("<out>") || normalize(arg) !== arg) return normalize(arg);
          const path = isAbsolute(arg) ? arg : resolve(spawn.cwd, arg);
          let state: string;
          try {
            state = statSync(path).isFile() ? sha256File(path) : "";
          } catch {
            state = "";
          }
          if (state === "") return arg;
          const inside = roots.find((root) => path.startsWith(root + "/"));
          return `${inside ? path.slice(inside.length + 1) : path}@${state}`;
        }),
      }));
      let asm: string;
      try {
        asm = sha256File(output.asmPath);
      } catch {
        return null;
      }
      return sha256(
        stableStringify({
          salt: salt(),
          harness: harness(),
          resultInput,
          asm,
          spawns,
          compileOutput: normalize(output.compileOutput),
        }),
      );
    },
    readOutput<T>(key: string): T | null {
      if (!options.enabled) return null;
      const value = openStore().get("output", key);
      count("output", value === null ? "misses" : "hits");
      return value === null ? null : (JSON.parse(value) as T);
    },
    writeOutput<T>(key: string, payload: T): void {
      if (!options.enabled) return;
      openStore().put("output", key, JSON.stringify(payload));
      count("output", "writes");
    },
    forget(kind: string, key: string): void {
      if (options.enabled) openStore().delete(kind, key);
    },
    sampleAudit(entries: number): boolean {
      if (!options.enabled || auditsLeft <= 0 || entries <= 0) return false;
      // ~auditEntries por execução completa; no máximo 5% por entrada, para
      // iterar em poucos fixtures sem perder o cache.
      if (Math.random() >= Math.min(options.auditEntries / entries, 0.05)) return false;
      auditsLeft -= 1;
      stats.audited += 1;
      return true;
    },
    sampleStageAudit(): boolean {
      if (!options.enabled || options.auditEntries <= 0 || Math.random() >= 0.05) return false;
      stats.audited += 1;
      return true;
    },
    expectedMs(id: string): number | null {
      if (!options.enabled) return null;
      const value = openStore().get("timing", id);
      return value === null ? null : (JSON.parse(value) as number);
    },
    recordMs(id: string, ms: number): void {
      if (options.enabled) openStore().put("timing", id, JSON.stringify(Math.round(ms)));
    },
    finish(): string {
      if (!store) return `sem uso (${storeFile})`;
      const report = store.prune();
      store.close();
      store = null;
      const mb = (bytes: number): string => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
      return `${mb(storeFileBytes(storeFile))} em disco, ${report.removed} descartadas pelo teto de ${mb(options.maxBytes)} (${storeFile})`;
    },
  };
}

/** Variáveis que mudam o que o compilador gera (`NTSC_*`), sem as do próprio check. */
function compilerEnvironment(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!name.startsWith("NTSC_") || value === undefined) continue;
    if (name.startsWith("NTSC_CHECK_COMPILER_") || name.startsWith("NTSC_BUILD_TRACE_")) continue;
    env[name] = value;
  }
  return env;
}

/**
 * A v1 guardava asm e binário por geração do repositório; não deixar sobrar.
 * Só apaga versão parada há 2 h: um check com código antigo (snapshot de outra
 * sessão) pode estar gravando nela agora.
 */
function removeLegacyVersions(dir: string): void {
  if (!/^v\d+$/.test(basename(dir))) return;
  const parent = dirname(dir);
  if (!existsSync(parent)) return;
  const idleSince = Date.now() - 2 * 60 * 60 * 1000;
  for (const name of readdirSync(parent)) {
    if (!/^v\d+$/.test(name) || name === basename(dir)) continue;
    const legacy = join(parent, name);
    const busy = [legacy, ...readdirSync(legacy).map((child) => join(legacy, child))].some((path) => {
      try {
        return statSync(path).mtimeMs > idleSince;
      } catch {
        return false;
      }
    });
    if (!busy) rmSync(legacy, { recursive: true, force: true });
  }
}

function realpathOr(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function hashFiles(files: string[]): string {
  const hash = createHash("sha256");
  for (const file of [...files].sort()) {
    hash.update(file);
    hash.update("\0");
    try {
      hash.update(readFileSync(file));
    } catch {
      hash.update("\0missing");
    }
  }
  return hash.digest("hex");
}

function statsForKind(
  stats: CheckCompilerCacheStats,
  kind: string,
): { hits: number; misses: number; writes: number } {
  return (stats.byKind[kind] ??= { hits: 0, misses: 0, writes: 0 });
}

function computeRepoStateHash(root: string): string {
  const hash = createHash("sha256");
  hash.update(CHECK_COMPILER_CACHE_VERSION);
  for (const file of listCacheRelevantFiles(root)) {
    const abs = resolve(root, file);
    try {
      if (!statSync(abs).isFile()) continue;
      hash.update("\0file\0");
      hash.update(file);
      hash.update("\0");
      hash.update(readFileSync(abs));
    } catch {
      hash.update("\0missing\0");
      hash.update(file);
    }
  }
  return hash.digest("hex");
}

export function listCacheRelevantFiles(root: string): string[] {
  const files = new Set<string>();
  for (const file of readGitList(root, ["ls-files", "-z"])) files.add(file);
  for (const file of readGitList(root, ["ls-files", "--others", "--exclude-standard", "-z"])) {
    files.add(file);
  }
  return [...files].filter(isCacheRelevantPath).sort();
}

const GIT_LIST_MAX_BUFFER_BYTES = 512 * 1024 * 1024;

function readGitList(root: string, args: string[]): string[] {
  const proc = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: GIT_LIST_MAX_BUFFER_BYTES,
  });
  if (proc.error !== undefined) {
    throw new Error(`[check-compiler-cache] git ${args.join(" ")} falhou: ${String(proc.error)}`);
  }
  if (proc.status !== 0) {
    throw new Error(
      `[check-compiler-cache] git ${args.join(" ")} saiu com status ${String(proc.status)}: ${proc.stderr ?? ""}`,
    );
  }
  return `${proc.stdout ?? ""}`
    .split("\0")
    .map((file) => file.trim())
    .filter((file) => file.length > 0);
}

function isCacheRelevantPath(file: string): boolean {
  // Memória do agente: muda a cada `mem log` e não é entrada de nenhum teste.
  if (file.startsWith("documentation/agents/")) return false;
  return (
    file === "package.json" ||
    file === "AGENTS.md" ||
    file === "bun.lock" ||
    file === "cli.ts" ||
    file === "tests/compiler.test.ts" ||
    file === "feature-matrix.json" ||
    file.startsWith("documentation/") ||
    file.startsWith("scripts/") ||
    file.startsWith("fixtures/checks/") ||
    file.startsWith("packages/") ||
    isCacheRelevantExamplePath(file)
  );
}

function isCacheRelevantExamplePath(file: string): boolean {
  // apps imported by matrix fixtures: ts-native-ui-example (app_entry contract)
  // and css-conformance (the CSS scoreboard reads its generated data modules).
  if (
    !file.startsWith("examples/ts-native-ui-example/") &&
    !file.startsWith("fixtures/screens/css-conformance/")
  ) {
    return false;
  }
  return (
    !file.includes("/.gradle/") &&
    !file.includes("/.cxx/") &&
    !file.includes("/build/")
  );
}

function readCommand(root: string, command: string, args: string[]): string {
  const proc = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
  });
  return proc.status === 0 ? `${proc.stdout ?? ""}`.trim() : "unavailable";
}

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(object[key])}`)
    .join(",")}}`;
}
