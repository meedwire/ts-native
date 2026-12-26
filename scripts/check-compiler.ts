import { spawn, spawnSync } from "child_process";
import { readdirSync, readFileSync, rmSync } from "fs";
import { availableParallelism } from "os";
import { basename, resolve } from "path";
import { CompilePool } from "./build-cache/compile-pool.ts";
import { createCheckCompilerCache } from "./check-compiler-cache.ts";
import { boundedFolder, scratchFolder } from "../packages/ts-native-compiler/src/pipeline/cache-root.ts";

type FeatureStatus = "supported" | "partial" | "unsupported";
type FeatureMode = "compile" | "run";
type QuickPolicy = "fast" | "coverage";
type QuickTier = "fast" | "e2e" | "coverage";
type OptLevel = "O0" | "O1" | "O2";
type CheckMode = "quick" | "full";
type CheckDomain = "all" | "ts-native" | "ts-native-ui";
type RequestedCheckDomain = CheckDomain | "auto";
type StageId =
  | "ai"
  | "unit"
  | "cli-unit"
  | "performance-precision"
  | "json-stringify-perf"
  | "json-parse-perf"
  | "matrix"
  | "optimizer-perf"
  | "optimizer-baseline"
  | "date-parity";

interface FeatureAssertions {
  exitCode?: number;
  stdoutIncludes?: string[];
  stdoutExcludes?: string[];
  stdoutOrdered?: string[];
  asmIncludes?: string[];
  asmExcludes?: string[];
  asmScope?: "full" | "main";
  /**
   * `mode: "compile"`: a compilação DEVE falhar. Serve para travar mensagem de
   * erro do compilador (trava que existe justamente para não deixar um caso
   * passar calado). `compileOutputIncludes` casa contra stdout+stderr do
   * `cli.ts compile`.
   */
  compileFails?: boolean;
  compileOutputIncludes?: string[];
}

interface FeatureEntry {
  id: string;
  feature: string;
  status: FeatureStatus;
  mode: FeatureMode;
  fixture: string;
  assertions: FeatureAssertions;
  optLevel?: OptLevel;
  quick?: boolean;
  quickTier?: QuickTier;
}

interface FeatureMatrix {
  version: number;
  features: FeatureEntry[];
}

interface ProcessResult {
  ok: boolean;
  command: string;
  status: number;
  output: string;
  elapsedMs: number;
  timedOut: boolean;
}

interface MatrixTiming {
  entryId: string;
  fixture: string;
  compileMs: number;
  runMs: number;
  asmAssertMs: number;
  totalMs: number;
  cacheHit: boolean;
}

interface MatrixResult {
  entry: FeatureEntry;
  failures: string[];
  logs: string[];
  timing: MatrixTiming;
}

interface CompiledArtifact {
  outBase: string;
  asmPath: string;
  compileResult: ProcessResult;
  /** Rastreio das entradas da compilação (chave do cache); `null` com cache desligado. */
  tracePath: string | null;
  startedAtMs: number;
}

interface CachedUnitResult {
  ok: true;
}

interface CachedAiResult {
  ok: true;
}

interface CachedCliUnitResult {
  ok: true;
}

interface CachedMatrixResult {
  entryId: string;
  fixture: string;
  compileMs: number;
  runMs: number;
  asmAssertMs: number;
  logs: string[];
}

interface StageTiming {
  label: string;
  elapsedMs: number;
}

interface AutoDomainResolution {
  domain: CheckDomain;
  changedFiles: number;
  shared: number;
  tsNative: number;
  tsNativeUi: number;
  unclassified: number;
  reason: string;
}

const ROOT = resolve(import.meta.dir, "..");
const MATRIX_PATH = resolve(ROOT, "feature-matrix.json");
const STAGE_ORDER: readonly StageId[] = [
  "ai",
  "unit",
  "cli-unit",
  "performance-precision",
  "json-stringify-perf",
  "json-parse-perf",
  "matrix",
  "optimizer-perf",
  "optimizer-baseline",
  "date-parity",
] as const;
const CHECK_DOMAINS: readonly RequestedCheckDomain[] = [
  "all",
  "ts-native",
  "ts-native-ui",
  "auto",
] as const;
const TS_NATIVE_UI_UNIT_PATTERN = "ts-native-ui|android web";

interface ParsedArgs {
  mode: CheckMode;
  enabledStages: Set<StageId>;
  featureIds: Set<string> | null;
  domain: CheckDomain;
  requestedDomain: RequestedCheckDomain;
  profile: boolean;
  quickPolicy: QuickPolicy;
}

let lastAutoDomainResolution: AutoDomainResolution | null = null;
const stageTimings: StageTiming[] = [];
let lastMatrixTimings: MatrixTiming[] = [];
let lastMatrixConcurrency = 1;
let matrixCompileArtifactId = 0;
/** Entradas da matriz nesta execução (base do sorteio da auditoria do cache). */
let matrixEntryTotal = 0;
let changedFilesCache: string[] | null = null;

function parseCsvArg(flag: string): string[] {
  const prefix = `${flag}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  if (!match) return [];
  return match
    .slice(prefix.length)
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

function parseValueArg(flag: string): string | null {
  const prefix = `${flag}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length).trim() : null;
}

function parseArgs(): ParsedArgs {
  if (process.argv.includes("--list-stages")) {
    console.log(STAGE_ORDER.join("\n"));
    process.exit(0);
  }

  const mode: CheckMode = process.argv.includes("--mode=quick") ? "quick" : "full";
  const requestedDomain = parseRequestedDomain();
  const quickPolicy = parseQuickPolicy();
  const defaultStages = new Set<StageId>(
    mode === "quick"
      ? ["ai", "unit", "cli-unit", "matrix"]
      : STAGE_ORDER,
  );
  const requestedOnly = parseCsvArg("--only");
  const requestedSkip = parseCsvArg("--skip");
  const requestedFeatures = parseCsvArg("--features");

  const parseStage = (raw: string): StageId => {
    if ((STAGE_ORDER as readonly string[]).includes(raw)) {
      return raw as StageId;
    }
    fail(
      `Stage inválido "${raw}". Use --list-stages para ver as opções suportadas.`,
    );
  };

  const enabledStages =
    requestedOnly.length > 0
      ? new Set<StageId>(requestedOnly.map(parseStage))
      : new Set<StageId>(defaultStages);

  for (const stage of requestedSkip.map(parseStage)) {
    enabledStages.delete(stage);
  }

  if (enabledStages.size === 0) {
    fail("Nenhuma etapa selecionada. Use --only ou remova --skip.");
  }

  return {
    mode,
    enabledStages,
    featureIds:
      requestedFeatures.length > 0 ? new Set(requestedFeatures) : null,
    domain: resolveCheckDomain(requestedDomain),
    requestedDomain,
    profile: isProfileRequested(),
    quickPolicy,
  };
}

function parseQuickPolicy(): QuickPolicy {
  const raw =
    parseValueArg("--quick-policy") ??
    process.env.NTSC_CHECK_COMPILER_QUICK_POLICY ??
    "fast";
  if (raw === "fast" || raw === "coverage") return raw;
  fail('Política quick inválida. Use --quick-policy=fast ou --quick-policy=coverage.');
}

function isProfileRequested(): boolean {
  return (
    process.argv.includes("--profile") ||
    process.env.NTSC_CHECK_COMPILER_PROFILE === "1"
  );
}

function parseRequestedDomain(): RequestedCheckDomain {
  const raw = parseValueArg("--domain") ?? parseValueArg("--scope") ?? "all";
  if ((CHECK_DOMAINS as readonly string[]).includes(raw)) {
    return raw as RequestedCheckDomain;
  }
  fail(
    `Domínio inválido "${raw}". Use --domain=all, --domain=ts-native, --domain=ts-native-ui ou --domain=auto.`,
  );
}

function resolveCheckDomain(domain: RequestedCheckDomain): CheckDomain {
  if (domain !== "auto") return domain;

  const changedFiles = readChangedFiles();
  if (changedFiles.length === 0) {
    lastAutoDomainResolution = {
      domain: "all",
      changedFiles: 0,
      shared: 0,
      tsNative: 0,
      tsNativeUi: 0,
      unclassified: 0,
      reason: "sem arquivos alterados",
    };
    return "all";
  }

  let touchesTsNative = false;
  let touchesTsNativeUi = false;
  let shared = 0;
  let tsNative = 0;
  let tsNativeUi = 0;
  let unclassified = 0;
  for (const file of changedFiles) {
    if (isSharedCheckPath(file)) {
      touchesTsNative = true;
      touchesTsNativeUi = true;
      shared += 1;
      continue;
    }
    const isUi = isTsNativeUiPath(file);
    const isNative = isTsNativePath(file);
    if (isUi) {
      touchesTsNativeUi = true;
      tsNativeUi += 1;
    }
    if (isNative) {
      touchesTsNative = true;
      tsNative += 1;
    }
    if (!isUi && !isNative) unclassified += 1;
  }

  const resolvedDomain: CheckDomain =
    touchesTsNativeUi && !touchesTsNative
      ? "ts-native-ui"
      : touchesTsNative && !touchesTsNativeUi
        ? "ts-native"
        : "all";
  lastAutoDomainResolution = {
    domain: resolvedDomain,
    changedFiles: changedFiles.length,
    shared,
    tsNative,
    tsNativeUi,
    unclassified,
    reason:
      resolvedDomain === "all"
        ? "escopo misto, compartilhado ou indefinido"
        : resolvedDomain === "ts-native-ui"
          ? "somente caminhos de ts-native-ui"
          : "somente caminhos de ts-native",
  };
  return resolvedDomain;
}

function readChangedFiles(): string[] {
  if (changedFilesCache) return changedFilesCache;
  const cliChangedFiles = parseCsvArg("--changed-files");
  const explicitFiles =
    cliChangedFiles.length > 0
      ? cliChangedFiles
      : parseEnvCsv("NTSC_CHECK_CHANGED_FILES");
  if (explicitFiles.length > 0) {
    changedFilesCache = [...new Set(explicitFiles)].sort();
    return changedFilesCache;
  }

  const files = new Set<string>();
  const base = parseValueArg("--changed-base") ?? process.env.NTSC_CHECK_CHANGED_BASE ?? "HEAD";
  const commands: string[][] = [
    ["git", "diff", "--name-only", base, "--"],
    ["git", "diff", "--name-only", "--cached", "--"],
    ["git", "ls-files", "--others", "--exclude-standard"],
  ];

  for (const [command, ...args] of commands) {
    const result = spawnSync(command, args, {
      cwd: ROOT,
      encoding: "utf8",
    });
    if (result.status !== 0) continue;
    for (const raw of `${result.stdout ?? ""}`.split("\n")) {
      const file = raw.trim();
      if (file.length > 0) files.add(file);
    }
  }

  changedFilesCache = [...files].sort();
  return changedFilesCache;
}

function parseEnvCsv(name: string): string[] {
  const raw = process.env[name];
  if (!raw) return [];
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

function isSharedCheckPath(file: string): boolean {
  return (
    file === "package.json" ||
    file === "bun.lock" ||
    file === "bun.lockb" ||
    file === "tests/compiler.test.ts" ||
    file === "feature-matrix.json" ||
    file === "scripts/check-ai.ts" ||
    file === "scripts/check-compiler.ts" ||
    file.startsWith("packages/ts-native-compiler/src/pipeline/android-web-") ||
    file.startsWith("packages/ts-native-compiler/src/pipeline/macos-web-") ||
    file.startsWith("packages/ts-native-compiler/src/runtime/android/")
  );
}

function isTsNativeUiPath(file: string): boolean {
  return (
    file.startsWith("packages/ts-native-ui") ||
    file.startsWith("fixtures/checks/ts-native-ui/") ||
    file.startsWith("examples/ts-native-ui-example/") ||
    file.startsWith("scripts/android-web-") ||
    file.startsWith("scripts/macos-web-") ||
    file.startsWith("documentation/skills/ts-native-ui-css-migration/")
  );
}

/**
 * Caminhos cujos testes moram em `packages/ts-native/src`: o proprio CLI e o
 * kit que ele usa para linkar Android/Windows (`build-lib.ts` chama o kit
 * direto, entao mexer no kit muda o comportamento do `ts-native build`).
 */
function isTsNativeCliPath(file: string): boolean {
  return (
    file.startsWith("packages/ts-native/") ||
    file.startsWith("packages/ts-native-module-kit/")
  );
}

function isTsNativePath(file: string): boolean {
  if (isTsNativeUiPath(file)) return false;
  return (
    file === "cli.ts" ||
    file === "index.ts" ||
    file.startsWith("packages/ts-native-compiler/") ||
    file.startsWith("packages/ts-native-asm/") ||
    file.startsWith("fixtures/checks/") ||
    file.startsWith("scripts/")
  );
}

const ARGS = parseArgs();
const MODE = ARGS.mode;
const workdir = scratchFolder(`ntsc-check-${MODE}`);
const COMMAND_TIMEOUT_MS = readOptionalPositiveInt(
  process.env.NTSC_CHECK_COMPILER_COMMAND_TIMEOUT_MS,
  "NTSC_CHECK_COMPILER_COMMAND_TIMEOUT_MS",
);
const TRACE_STAGE_TIMINGS = process.env.NTSC_CHECK_COMPILER_TRACE_STAGE_TIMINGS === "1";
const PROFILE = ARGS.profile;
const QUICK_POLICY = MODE === "quick" ? ARGS.quickPolicy : "coverage";
const MATRIX_CONCURRENCY =
  readOptionalPositiveInt(
    process.env.NTSC_CHECK_COMPILER_MATRIX_CONCURRENCY,
    "NTSC_CHECK_COMPILER_MATRIX_CONCURRENCY",
  ) ?? defaultMatrixConcurrency(MODE);
const UNIT_TEST_HEARTBEAT_MS = readOptionalPositiveInt(
  process.env.NTSC_CHECK_COMPILER_UNIT_HEARTBEAT_MS,
  "NTSC_CHECK_COMPILER_UNIT_HEARTBEAT_MS",
) ?? 30_000;
const CACHE = createCheckCompilerCache({
  root: ROOT,
  // One for all the worktrees: the dependencies are named from the root of the checkout.
  dir: resolve(ROOT, process.env.NTSC_CHECK_COMPILER_CACHE_DIR ?? boundedFolder("check-compiler/v2")),
  maxBytes:
    (readOptionalPositiveInt(
      process.env.NTSC_CHECK_COMPILER_CACHE_MAX_MB,
      "NTSC_CHECK_COMPILER_CACHE_MAX_MB",
    ) ?? 256) *
    1024 *
    1024,
  harnessFiles: [
    resolve(import.meta.dir, "check-compiler.ts"),
    resolve(import.meta.dir, "check-compiler-cache.ts"),
  ],
  // Acertos re-executados por execução para conferir o cache; 0 desliga.
  auditEntries: Number(process.env.NTSC_CHECK_COMPILER_CACHE_AUDIT ?? "3") || 0,
  enabled:
    process.env.NTSC_CHECK_COMPILER_CACHE !== "0" &&
    !process.argv.includes("--no-cache"),
  verify:
    process.env.NTSC_CHECK_COMPILER_VERIFY_CACHE === "1" ||
    process.argv.includes("--verify-cache"),
});
if (
  process.env.NTSC_CHECK_COMPILER_CLEAR_CACHE === "1" ||
  process.argv.includes("--clear-cache")
) {
  CACHE.clear();
}

/**
 * Compilador quente: workers que carregam o `cli.ts` uma vez e compilam vários
 * fixtures (scripts/build-cache/compile-pool.ts). Só com
 * `NTSC_CHECK_COMPILER_WARM=1` e quando o `cli.ts` exporta `runCompileCommand`
 * (que zera o estado de processo do compilador a cada compilação); worker que
 * morre cai para o processo novo.
 */
const WARM_POOL: CompilePool | null =
  process.env.NTSC_CHECK_COMPILER_WARM === "1" &&
  /export function runCompileCommand\b/.test(readFileSync(resolve(ROOT, "cli.ts"), "utf8"))
    ? new CompilePool({
        size: MATRIX_CONCURRENCY,
        modulePath: resolve(ROOT, "cli.ts"),
        exportName: "runCompileCommand",
        cwd: ROOT,
        timeoutMs: COMMAND_TIMEOUT_MS ?? 10 * 60 * 1000,
      })
    : null;
const JSON_STRINGIFY_MAX_RATIO_VS_BUN = 96;

function defaultMatrixConcurrency(mode: CheckMode): number {
  if (mode === "full") return 1;
  let parallelism = 1;
  try {
    parallelism = availableParallelism();
  } catch {
    parallelism = 1;
  }
  return Math.max(1, Math.min(4, parallelism - 1));
}

function runCommand(command: string, args: string[]): ProcessResult {
  const start = process.hrtime.bigint();
  const proc = spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
    timeout: COMMAND_TIMEOUT_MS,
  });
  const status = proc.status ?? -1;
  const output = `${proc.stdout ?? ""}${proc.stderr ?? ""}`;
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1_000_000;
  if (TRACE_STAGE_TIMINGS) {
    console.log(
      `[check-compiler]   comando ${command} ${args.join(" ")}: ${formatDuration(elapsedMs)}${proc.error?.code === "ETIMEDOUT" ? " (timeout)" : ""}`,
    );
  }
  return {
    ok: status === 0,
    command: `${command} ${args.join(" ")}`.trim(),
    status,
    output,
    elapsedMs,
    timedOut: proc.error?.code === "ETIMEDOUT",
  };
}

function runBufferedCommand(
  command: string,
  args: string[],
  env?: Record<string, string>,
): Promise<ProcessResult> {
  return new Promise((resolveResult) => {
    const start = process.hrtime.bigint();
    const child = spawn(command, args, {
      cwd: ROOT,
      env: env ? { ...process.env, ...env } : process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    let timedOut = false;
    let timeoutHandle: NodeJS.Timeout | undefined;
    let settled = false;

    const cleanup = (): void => {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    };

    const finish = (status: number): void => {
      if (settled) return;
      settled = true;
      cleanup();
      const elapsedMs = Number(process.hrtime.bigint() - start) / 1_000_000;
      if (TRACE_STAGE_TIMINGS) {
        console.log(
          `[check-compiler]   comando ${command} ${args.join(" ")}: ${formatDuration(elapsedMs)}${timedOut ? " (timeout)" : ""}`,
        );
      }
      resolveResult({
        ok: status === 0,
        command: `${command} ${args.join(" ")}`.trim(),
        status,
        output: `${stdoutChunks.join("")}${stderrChunks.join("")}`,
        elapsedMs,
        timedOut,
      });
    };

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");

    child.stdout?.on("data", (chunk: string) => {
      stdoutChunks.push(chunk);
    });

    child.stderr?.on("data", (chunk: string) => {
      stderrChunks.push(chunk);
    });

    child.on("error", (error) => {
      stderrChunks.push(`${String(error)}\n`);
      finish(-1);
    });

    child.on("close", (status) => {
      finish(status ?? (timedOut ? 124 : -1));
    });

    if (COMMAND_TIMEOUT_MS != null) {
      timeoutHandle = setTimeout(() => {
        timedOut = true;
        child.kill("SIGTERM");
        setTimeout(() => child.kill("SIGKILL"), 1_000).unref();
      }, COMMAND_TIMEOUT_MS);
      timeoutHandle.unref();
    }
  });
}

async function runFeatureBinaryAsync(command: string): Promise<ProcessResult> {
  const maxAttempts = 8;
  let attempt = 1;
  let lastResult = await runBufferedCommand(command, []);
  while (
    attempt < maxAttempts &&
    lastResult.status === -1 &&
    lastResult.output.length === 0
  ) {
    attempt += 1;
    lastResult = await runBufferedCommand(command, []);
  }
  return lastResult;
}

function runStreamingCommand(
  command: string,
  args: string[],
  options: {
    heartbeatLabel?: string;
    heartbeatIntervalMs?: number;
    env?: NodeJS.ProcessEnv;
  } = {},
): Promise<ProcessResult> {
  return new Promise((resolveResult) => {
    const start = process.hrtime.bigint();
    const child = spawn(command, args, {
      cwd: ROOT,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    let timedOut = false;
    let timeoutHandle: NodeJS.Timeout | undefined;
    let heartbeatHandle: NodeJS.Timeout | undefined;
    let settled = false;

    const cleanup = (): void => {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      if (heartbeatHandle) clearInterval(heartbeatHandle);
    };

    const finish = (status: number): void => {
      if (settled) return;
      settled = true;
      cleanup();
      const elapsedMs = Number(process.hrtime.bigint() - start) / 1_000_000;
      if (TRACE_STAGE_TIMINGS) {
        console.log(
          `[check-compiler]   comando ${command} ${args.join(" ")}: ${formatDuration(elapsedMs)}${timedOut ? " (timeout)" : ""}`,
        );
      }
      resolveResult({
        ok: status === 0,
        command: `${command} ${args.join(" ")}`.trim(),
        status,
        output: `${stdoutChunks.join("")}${stderrChunks.join("")}`,
        elapsedMs,
        timedOut,
      });
    };

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");

    child.stdout?.on("data", (chunk: string) => {
      stdoutChunks.push(chunk);
      process.stdout.write(chunk);
    });

    child.stderr?.on("data", (chunk: string) => {
      stderrChunks.push(chunk);
      process.stderr.write(chunk);
    });

    child.on("error", (error) => {
      stderrChunks.push(`${String(error)}\n`);
      finish(-1);
    });

    child.on("close", (status) => {
      finish(status ?? (timedOut ? 124 : -1));
    });

    if (COMMAND_TIMEOUT_MS != null) {
      timeoutHandle = setTimeout(() => {
        timedOut = true;
        child.kill("SIGTERM");
        setTimeout(() => child.kill("SIGKILL"), 1_000).unref();
      }, COMMAND_TIMEOUT_MS);
      timeoutHandle.unref();
    }

    const heartbeatLabel = options.heartbeatLabel?.trim();
    if (
      heartbeatLabel &&
      (options.heartbeatIntervalMs ?? UNIT_TEST_HEARTBEAT_MS) > 0
    ) {
      const heartbeatIntervalMs =
        options.heartbeatIntervalMs ?? UNIT_TEST_HEARTBEAT_MS;
      heartbeatHandle = setInterval(() => {
        const elapsedMs = Number(process.hrtime.bigint() - start) / 1_000_000;
        console.log(
          `[check-compiler] ${heartbeatLabel} ainda em execução... ${formatDuration(elapsedMs)}`,
        );
      }, heartbeatIntervalMs);
      heartbeatHandle.unref();
    }
  });
}

function readOptionalPositiveInt(
  raw: string | undefined,
  envName: string,
): number | undefined {
  if (raw == null || raw.trim().length === 0) return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    fail(
      `Valor inválido em ${envName}: ${raw}. Use inteiro positivo em milissegundos.`,
    );
  }
  return value;
}

function formatDuration(ms: number): string {
  return `${ms.toFixed(ms >= 100 ? 0 : 2)}ms`;
}

async function runStage<T>(label: string, fn: () => T | Promise<T>): Promise<T> {
  const start = process.hrtime.bigint();
  try {
    return await fn();
  } finally {
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1_000_000;
    if (PROFILE) stageTimings.push({ label, elapsedMs });
    console.log(`[check-compiler] Etapa ${label}: ${formatDuration(elapsedMs)}`);
  }
}

function fail(message: string): never {
  console.error(`\n[check-compiler] ERRO: ${message}`);
  process.exit(1);
}

function resolveChecksFixturePath(repoRelativePath: string): string {
  return resolve(ROOT, repoRelativePath);
}

function ensureArray(value: unknown, name: string): string[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    fail(`Campo inválido "${name}" em ${MATRIX_PATH}. Esperado: string[]`);
  }
  return value as string[];
}

function validateEntry(entry: FeatureEntry, index: number): void {
  const loc = `features[${index}]`;
  if (!entry.id || typeof entry.id !== "string") fail(`${loc}.id é obrigatório`);
  if (!entry.feature || typeof entry.feature !== "string")
    fail(`${loc}.feature é obrigatório`);
  if (!["supported", "partial", "unsupported"].includes(entry.status))
    fail(`${loc}.status inválido: ${String(entry.status)}`);
  if (!["compile", "run"].includes(entry.mode))
    fail(`${loc}.mode inválido: ${String(entry.mode)}`);
  if (!entry.fixture || typeof entry.fixture !== "string")
    fail(`${loc}.fixture é obrigatório`);
  if (!entry.assertions || typeof entry.assertions !== "object")
    fail(`${loc}.assertions é obrigatório`);
  if (
    entry.optLevel != null &&
    entry.optLevel !== "O0" &&
    entry.optLevel !== "O1" &&
    entry.optLevel !== "O2"
  ) {
    fail(`${loc}.optLevel inválido: ${String(entry.optLevel)} (use O0|O1|O2)`);
  }

  ensureArray(entry.assertions.stdoutIncludes, `${loc}.assertions.stdoutIncludes`);
  ensureArray(entry.assertions.stdoutExcludes, `${loc}.assertions.stdoutExcludes`);
  ensureArray(entry.assertions.stdoutOrdered, `${loc}.assertions.stdoutOrdered`);
  ensureArray(entry.assertions.asmIncludes, `${loc}.assertions.asmIncludes`);
  ensureArray(entry.assertions.asmExcludes, `${loc}.assertions.asmExcludes`);
  if (
    entry.assertions.asmScope != null &&
    entry.assertions.asmScope !== "full" &&
    entry.assertions.asmScope !== "main"
  ) {
    fail(
      `${loc}.assertions.asmScope inválido: ${String(entry.assertions.asmScope)} (use full|main)`,
    );
  }

  if (
    entry.assertions.exitCode != null &&
    typeof entry.assertions.exitCode !== "number"
  ) {
    fail(`${loc}.assertions.exitCode deve ser number`);
  }

  ensureArray(
    entry.assertions.compileOutputIncludes,
    `${loc}.assertions.compileOutputIncludes`,
  );
  if (
    entry.assertions.compileFails != null &&
    typeof entry.assertions.compileFails !== "boolean"
  ) {
    fail(`${loc}.assertions.compileFails deve ser boolean`);
  }
  if (entry.assertions.compileFails === true && entry.mode !== "compile") {
    fail(`${loc}.assertions.compileFails exige mode=compile`);
  }
  if (
    (entry.assertions.compileOutputIncludes?.length ?? 0) > 0 &&
    entry.assertions.compileFails !== true
  ) {
    fail(`${loc}.assertions.compileOutputIncludes exige compileFails=true`);
  }
}

function parseMatrix(): FeatureMatrix {
  let raw: string;
  try {
    raw = readFileSync(MATRIX_PATH, "utf8");
  } catch {
    fail(`Não foi possível ler ${MATRIX_PATH}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    fail(`JSON inválido em ${MATRIX_PATH}`);
  }

  if (!parsed || typeof parsed !== "object") {
    fail(`Estrutura inválida em ${MATRIX_PATH}`);
  }

  const matrix = parsed as FeatureMatrix;
  if (typeof matrix.version !== "number") fail(`Campo "version" inválido`);
  if (!Array.isArray(matrix.features)) fail(`Campo "features" deve ser array`);

  matrix.features.forEach((entry, index) => validateEntry(entry, index));
  return matrix;
}

function assertIncludes(output: string, values: string[], label: string): string[] {
  return values
    .filter((v) => !output.includes(v))
    .map((v) => `${label}: saída não contém "${v}"`);
}

function assertExcludes(output: string, values: string[], label: string): string[] {
  return values
    .filter((v) => output.includes(v))
    .map((v) => `${label}: saída contém valor proibido "${v}"`);
}

function assertOrdered(output: string, values: string[], label: string): string[] {
  const failures: string[] = [];
  let cursor = 0;
  for (const value of values) {
    const idx = output.indexOf(value, cursor);
    if (idx < 0) {
      failures.push(`${label}: ordem inválida, não encontrou "${value}" após índice ${cursor}`);
      continue;
    }
    cursor = idx + value.length;
  }
  return failures;
}

function selectAsmScope(
  asm: string,
  entry: FeatureEntry,
  failures: string[],
): string {
  const scope = entry.assertions.asmScope ?? "full";
  if (scope === "full") return asm;

  const mainStart = asm.indexOf(".globl _main");
  if (mainStart < 0) {
    failures.push(`[${entry.id}] asm: não encontrou símbolo _main para asmScope=main`);
    return asm;
  }
  const nextGlobal = asm.indexOf(".globl ", mainStart + 1);
  return nextGlobal >= 0 ? asm.slice(mainStart, nextGlobal) : asm.slice(mainStart);
}

function resolveAiMode(): "warning" | "strict" {
  const override = process.env.NTSC_CHECK_AI_MODE;
  if (override === "warning" || override === "strict") return override;
  return "strict";
}

function runAiChecks(): string[] {
  const aiMode = resolveAiMode();
  console.log(
    `[check-compiler] Executando guardrails de IA (${aiMode === "strict" ? "bloqueante" : "warning"})...`,
  );
  let cacheKey: string | null = null;
  if (CACHE.enabled) {
    cacheKey = CACHE.buildKey("ai", { aiMode });
    const cached = CACHE.read<CachedAiResult>("ai", cacheKey);
    if (cached && !CACHE.verify) {
      console.log("[check-compiler] Guardrails: OK (cache)");
      return [];
    }
  }

  const res = runCommand("bun", ["run", "scripts/check-ai.ts", `--mode=${aiMode}`]);
  if (res.ok) {
    console.log("[check-compiler] Guardrails: OK");
    if (cacheKey) CACHE.write<CachedAiResult>("ai", cacheKey, { ok: true });
    return [];
  }

  if (aiMode === "warning") {
    console.warn(
      "[check-compiler] WARNING: guardrails reportaram violações (fase não bloqueante)",
    );
    if (res.output.trim().length > 0) {
      console.warn(res.output.trim());
    }
    return [];
  }

  return [
    "Falha nos guardrails de IA (modo bloqueante)",
    `Comando: ${res.command}`,
    `Status: ${res.status}`,
    res.output.trim(),
  ];
}

async function runUnitTests(domain: CheckDomain): Promise<string[]> {
  const args = ["test", "./tests/compiler.test.ts"];
  if (domain === "ts-native-ui") {
    args.push("--test-name-pattern", TS_NATIVE_UI_UNIT_PATTERN);
  } else if (domain === "ts-native") {
    args.push(
      "--test-name-pattern",
      `^(?!.*(${TS_NATIVE_UI_UNIT_PATTERN})).*$`,
    );
  }

  console.log(
    `[check-compiler] Executando testes unitários do compilador (${domain})...`,
  );
  // Chave = estado do que o `bun test` (e todo processo Bun filho) leu.
  const stageInput = {
    stage: "unit",
    args,
    domain,
    mode: MODE,
    quickPolicy: MODE === "quick" ? QUICK_POLICY : "coverage",
  };
  const stageHit = CACHE.lookupTraced<CachedUnitResult>(stageInput, {});
  if (stageHit && !CACHE.verify && !CACHE.sampleStageAudit()) {
    console.log("[check-compiler] Testes unitários: OK (cache)");
    return [];
  }
  let traced: ReturnType<typeof CACHE.traceStage> = null;
  const startedAtMs = Date.now();

  if (MODE === "quick" && QUICK_POLICY === "fast") {
    // Os smoke tests chamam `bun run cli.ts` por spawnSync herdando o ambiente:
    // rastreados pelo mesmo BUN_OPTIONS, só durante a chamada (síncrona).
    traced = CACHE.traceStage();
    const saved = { BUN_OPTIONS: process.env.BUN_OPTIONS, NTSC_BUILD_TRACE_DIR: process.env.NTSC_BUILD_TRACE_DIR };
    if (traced) Object.assign(process.env, traced.env);
    let smokeFailures: string[];
    try {
      smokeFailures = runQuickFastSmokeTests();
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
    if (smokeFailures.length > 0) {
      if (traced) rmSync(traced.traceDir, { recursive: true, force: true });
      if (stageHit) CACHE.forget("result", stageHit.key);
      return smokeFailures;
    }
  } else {
    traced = CACHE.traceStage();
    const res = await runStreamingCommand("bun", args, {
      heartbeatLabel: "tests/compiler.test.ts",
      env: traced ? { ...process.env, ...traced.env } : undefined,
    });
    if (!res.ok) {
      if (traced) rmSync(traced.traceDir, { recursive: true, force: true });
      if (stageHit) CACHE.forget("result", stageHit.key);
      return [
        "Falha nos testes unitários (compiler.test.ts)",
        `Comando: ${res.command}`,
        `Status: ${res.status}`,
        res.output.trim(),
      ];
    }
  }
  console.log("[check-compiler] Testes unitários: OK");
  if (traced) {
    CACHE.storeTraced<CachedUnitResult>(stageInput, {}, { traceDir: traced.traceDir, startedAtMs }, { ok: true });
    rmSync(traced.traceDir, { recursive: true, force: true });
  }
  return [];
}

/**
 * Testes do `@meedwire/ts-native` (`init`/`build`/`run`/`eject` e o e2e do bin).
 *
 * Ficam num passo proprio porque nao sao do compilador: o arquivo
 * `compiler.test.ts` nao os enxerga, e sem este passo a unica coisa que segurava
 * o CLI era rodar `bun test` na mao. Em `quick` so roda quando algum arquivo
 * alterado e do CLI (ou do kit que ele usa), na mesma logica de
 * `isSharedCheckPath`/`isTsNativeUiPath`; em `full` roda sempre.
 */
async function runCliUnitTests(): Promise<string[]> {
  const args = ["test", "packages/ts-native/src"];
  if (MODE === "quick" && !readChangedFiles().some(isTsNativeCliPath)) {
    console.log(
      "[check-compiler] Testes do @meedwire/ts-native: pulados (nenhum arquivo alterado em packages/ts-native ou packages/ts-native-module-kit)",
    );
    return [];
  }

  console.log("[check-compiler] Executando testes do @meedwire/ts-native...");
  const stageInput = { stage: "cli-unit", args, mode: MODE };
  const stageHit = CACHE.lookupTraced<CachedCliUnitResult>(stageInput, {});
  if (stageHit && !CACHE.verify && !CACHE.sampleStageAudit()) {
    console.log("[check-compiler] Testes do @meedwire/ts-native: OK (cache)");
    return [];
  }

  const traced = CACHE.traceStage();
  const startedAtMs = Date.now();
  const res = await runStreamingCommand("bun", args, {
    heartbeatLabel: "packages/ts-native/src",
    env: traced ? { ...process.env, ...traced.env } : undefined,
  });
  if (!res.ok) {
    if (traced) rmSync(traced.traceDir, { recursive: true, force: true });
    if (stageHit) CACHE.forget("result", stageHit.key);
    return [
      "Falha nos testes do @meedwire/ts-native (packages/ts-native/src)",
      `Comando: ${res.command}`,
      `Status: ${res.status}`,
      res.output.trim(),
    ];
  }
  console.log("[check-compiler] Testes do @meedwire/ts-native: OK");
  if (traced) {
    CACHE.storeTraced<CachedCliUnitResult>(stageInput, {}, { traceDir: traced.traceDir, startedAtMs }, { ok: true });
    rmSync(traced.traceDir, { recursive: true, force: true });
  }
  return [];
}

function runQuickFastSmokeTests(): string[] {
  const failures: string[] = [];
  const smokeOut = (name: string): string => resolve(workdir, `quick-smoke-${name}`);
  const existingFixture = resolveChecksFixturePath(
    "fixtures/checks/native-console/console-basic.ts",
  );
  const invalidOpt = runCommand("bun", [
    "run",
    "cli.ts",
    "compile",
    existingFixture,
    "-o",
    smokeOut("invalid-opt"),
    "--opt-level=OX",
  ]);
  if (invalidOpt.status === 0 || !invalidOpt.output.includes("Invalid --opt-level value")) {
    failures.push(
      "Falha no smoke CLI de --opt-level inválido",
      `Comando: ${invalidOpt.command}`,
      `Status: ${invalidOpt.status}`,
      invalidOpt.output.trim(),
    );
  }

  const missingEntry = runCommand("bun", [
    "run",
    "cli.ts",
    "compile",
    resolve(ROOT, "fixtures/missing/index.ts"),
    "-o",
    smokeOut("missing-entry"),
  ]);
  if (
    missingEntry.status === 0 ||
    !missingEntry.output.includes("[compile] entry não encontrado no programa:")
  ) {
    failures.push(
      "Falha no smoke CLI de entry inexistente",
      `Comando: ${missingEntry.command}`,
      `Status: ${missingEntry.status}`,
      missingEntry.output.trim(),
    );
  }

  const androidNoLink = runCommand("bun", [
    "run",
    "cli.ts",
    "compile",
    existingFixture,
    "-o",
    smokeOut("android-shared"),
    "--artifact=shared",
    "--platform=android",
    "--no-link",
  ]);
  if (androidNoLink.status !== 0 || !androidNoLink.output.includes("Built assembly:")) {
    failures.push(
      "Falha no smoke CLI de shared Android --no-link",
      `Comando: ${androidNoLink.command}`,
      `Status: ${androidNoLink.status}`,
      androidNoLink.output.trim(),
    );
  }

  return failures;
}

function runPerformancePrecisionChecks(): string[] {
  console.log("[check-compiler] Executando gate de precisão de native:performance...");
  const res = runCommand("bun", ["run", "scripts/compiler/check-performance-precision.ts"]);
  if (res.ok) {
    console.log("[check-compiler] Performance precision: OK");
    return [];
  }
  return [
    "Falha no gate de precisão de native:performance (check-performance-precision.ts)",
    `Comando: ${res.command}`,
    `Status: ${res.status}`,
    res.output.trim(),
  ];
}

function extractNumericMetric(output: string, label: string): number | null {
  const match = output.match(new RegExp(`${label}\\s+(-?[0-9]+(?:\\.[0-9]+)?)`));
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

function runNativeJsonPerfCheck(): string[] {
  console.log("[check-compiler] Executando benchmark de native:json stringify...");
  const fixture = resolveChecksFixturePath(
    "fixtures/checks/native-json/native_json_perf_stringify.ts",
  );
  const outBase = resolve(workdir, "native-json-perf");

  const compileResult = runCommand("bun", [
    "run",
    "cli.ts",
    "compile",
    fixture,
    "-o",
    outBase,
    "-O2",
  ]);
  if (!compileResult.ok) {
    return [
      "Falha ao compilar o benchmark de native:json stringify",
      `Comando: ${compileResult.command}`,
      `Status: ${compileResult.status}`,
      compileResult.output.trim(),
    ];
  }

  const nativeResult = runCommand(outBase, []);
  if (!nativeResult.ok) {
    return [
      "Falha ao executar o benchmark nativo de native:json stringify",
      `Comando: ${nativeResult.command}`,
      `Status: ${nativeResult.status}`,
      nativeResult.output.trim(),
    ];
  }

  const nativeChecksum = extractNumericMetric(nativeResult.output, "JSON_PERF_CHECKSUM");
  const nativeMs = extractNumericMetric(nativeResult.output, "JSON_PERF_NATIVE_MS");
  if (nativeChecksum !== 700000 || nativeMs == null) {
    return [
      "Saída inválida no benchmark nativo de native:json stringify",
      nativeResult.output.trim(),
    ];
  }

  const bunResult = runCommand("bun", [
    "-e",
    [
      'const sample={id:7,name:"Ada",active:true};',
      "let checksum=0;",
      "const start=performance.now();",
      "let i=0;",
      "while(i<20000){ const text = JSON.stringify(sample); checksum += text.length; i++; }",
      "const end=performance.now();",
      'console.log("JSON_PERF_CHECKSUM", checksum);',
      'console.log("JSON_PERF_BUN_MS", end-start);',
    ].join(""),
  ]);
  if (!bunResult.ok) {
    return [
      "Falha ao executar o baseline Bun de native:json stringify",
      `Comando: ${bunResult.command}`,
      `Status: ${bunResult.status}`,
      bunResult.output.trim(),
    ];
  }

  const bunChecksum = extractNumericMetric(bunResult.output, "JSON_PERF_CHECKSUM");
  const bunMs = extractNumericMetric(bunResult.output, "JSON_PERF_BUN_MS");
  if (bunChecksum !== 700000 || bunMs == null) {
    return [
      "Saída inválida no baseline Bun de native:json stringify",
      bunResult.output.trim(),
    ];
  }

  if (nativeMs > bunMs * JSON_STRINGIFY_MAX_RATIO_VS_BUN) {
    return [
      `native:json stringify ficou acima do envelope relativo ao baseline Bun no corpus canônico (${nativeMs.toFixed(3)}ms vs ${bunMs.toFixed(3)}ms; limite=${JSON_STRINGIFY_MAX_RATIO_VS_BUN}x)`,
      nativeResult.output.trim(),
      bunResult.output.trim(),
    ];
  }

  console.log(
    `[check-compiler] native:json stringify: OK (${nativeMs.toFixed(3)}ms native vs ${bunMs.toFixed(3)}ms bun)`,
  );
  return [];
}

function runNativeJsonParsePerfCheck(): string[] {
  console.log("[check-compiler] Executando benchmark de native:json parse...");
  const fixture = resolveChecksFixturePath(
    "fixtures/checks/native-json/native_json_perf_parse.ts",
  );
  const outBase = resolve(workdir, "native-json-parse-perf");

  const compileResult = runCommand("bun", [
    "run",
    "cli.ts",
    "compile",
    fixture,
    "-o",
    outBase,
  ]);
  if (!compileResult.ok) {
    return [
      "Falha ao compilar o benchmark de native:json parse",
      `Comando: ${compileResult.command}`,
      `Status: ${compileResult.status}`,
      compileResult.output.trim(),
    ];
  }

  const nativeResult = runCommand(outBase, []);
  if (!nativeResult.ok) {
    return [
      "Falha ao executar o benchmark nativo de native:json parse",
      `Comando: ${nativeResult.command}`,
      `Status: ${nativeResult.status}`,
      nativeResult.output.trim(),
    ];
  }

  const nativeChecksum = extractNumericMetric(nativeResult.output, "JSON_PARSE_PERF_CHECKSUM");
  const nativeMs = extractNumericMetric(nativeResult.output, "JSON_PARSE_PERF_NATIVE_MS");
  if (nativeChecksum !== 504000 || nativeMs == null) {
    return [
      "Saída inválida no benchmark nativo de native:json parse",
      nativeResult.output.trim(),
    ];
  }

  const bunResult = runCommand("bun", [
    "-e",
    [
      'const sample={id:7,name:"Ada",active:true,score:1.25,tags:["ts","native"],profile:{age:33}};',
      "const text=JSON.stringify(sample);",
      "let checksum=0;",
      "const start=performance.now();",
      "let i=0;",
      "while(i<12000){ const parsed=JSON.parse(text); checksum += parsed.id + parsed.profile.age + parsed.tags.length; i++; }",
      "const end=performance.now();",
      'console.log("JSON_PARSE_PERF_CHECKSUM", checksum);',
      'console.log("JSON_PARSE_PERF_BUN_MS", end-start);',
    ].join(""),
  ]);
  if (!bunResult.ok) {
    return [
      "Falha ao executar o baseline Bun de native:json parse",
      `Comando: ${bunResult.command}`,
      `Status: ${bunResult.status}`,
      bunResult.output.trim(),
    ];
  }

  const bunChecksum = extractNumericMetric(bunResult.output, "JSON_PARSE_PERF_CHECKSUM");
  const bunMs = extractNumericMetric(bunResult.output, "JSON_PARSE_PERF_BUN_MS");
  if (bunChecksum !== 504000 || bunMs == null) {
    return [
      "Saída inválida no baseline Bun de native:json parse",
      bunResult.output.trim(),
    ];
  }

  if (nativeMs > bunMs * 4) {
    return [
      `native:json parse saiu do envelope canônico (${nativeMs.toFixed(3)}ms native vs ${bunMs.toFixed(3)}ms bun)`,
      nativeResult.output.trim(),
      bunResult.output.trim(),
    ];
  }

  console.log(
    `[check-compiler] native:json parse: OK (${nativeMs.toFixed(3)}ms native vs ${bunMs.toFixed(3)}ms bun)`,
  );
  return [];
}

type CompileCache = Map<string, Promise<CompiledArtifact>>;
type CompileLinkRequirements = Map<string, boolean>;

function createCompileCacheKey(entry: FeatureEntry): string {
  return [
    entry.fixture,
    entry.optLevel ?? "O0",
    "artifact=executable",
    `platform=${process.platform}`,
    `arch=${process.arch}`,
    "format=default",
  ].join("\0");
}

function createPersistentCompileCacheInput(
  entry: FeatureEntry,
  linkRequired: boolean,
): Record<string, unknown> {
  return {
    fixture: entry.fixture,
    optLevel: entry.optLevel ?? "O0",
    artifactMode: "executable",
    platform: process.platform,
    arch: process.arch,
    format: "default",
    linkRequired,
  };
}

function createCompileLinkRequirements(
  entries: FeatureEntry[],
): CompileLinkRequirements {
  const requirements: CompileLinkRequirements = new Map();
  for (const entry of entries) {
    const cacheKey = createCompileCacheKey(entry);
    requirements.set(
      cacheKey,
      (requirements.get(cacheKey) ?? false) || entry.mode === "run",
    );
  }
  return requirements;
}

async function compileFeatureEntry(
  entry: FeatureEntry,
  outBase: string,
  linkRequired: boolean,
): Promise<CompiledArtifact> {
  const fixture = resolveChecksFixturePath(entry.fixture);
  // Rastreio pelo preload (`--preload=X`): ver scripts/check-compiler-cache.ts.
  const traced = CACHE.traceCompile(outBase);
  const cliArgs = ["compile", fixture, "-o", outBase];
  if (entry.optLevel) cliArgs.push(`-${entry.optLevel}`);
  if (!linkRequired) cliArgs.push("--no-link");
  const startedAtMs = Date.now();
  const warm = WARM_POOL ? await WARM_POOL.run(cliArgs, traced?.tracePath ?? null) : null;
  if (warm) {
    return {
      outBase,
      asmPath: `${outBase}.s`,
      compileResult: {
        ok: warm.status === 0,
        command: `bun cli.ts ${cliArgs.join(" ")} (worker quente)`,
        status: warm.status,
        output: `${warm.stdout}${warm.stderr}`,
        elapsedMs: warm.elapsedMs,
        timedOut: false,
      },
      tracePath: traced?.tracePath ?? null,
      startedAtMs,
    };
  }
  const compileArgs = [...(traced?.bunArgs ?? []), "cli.ts", ...cliArgs];
  const compileResult = await runBufferedCommand("bun", compileArgs, traced?.env);
  return {
    outBase,
    asmPath: `${outBase}.s`,
    compileResult,
    tracePath: traced?.tracePath ?? null,
    startedAtMs,
  };
}

function getCompiledArtifact(
  entry: FeatureEntry,
  compileCache: CompileCache,
  compileLinkRequirements: CompileLinkRequirements,
): { promise: Promise<CompiledArtifact>; cacheHit: boolean } {
  const cacheKey = createCompileCacheKey(entry);
  const cached = compileCache.get(cacheKey);
  if (cached) return { promise: cached, cacheHit: true };
  const linkRequired = compileLinkRequirements.get(cacheKey) ?? entry.mode === "run";

  const outBase = resolve(
    workdir,
    `matrix-${matrixCompileArtifactId++}-${entry.id}`,
  );
  const promise = compileFeatureEntry(entry, outBase, linkRequired).then(
    (artifact) => {
      if (!artifact.compileResult.ok) compileCache.delete(cacheKey);
      return artifact;
    },
    (error) => {
      compileCache.delete(cacheKey);
      throw error;
    },
  );
  compileCache.set(cacheKey, promise);
  return { promise, cacheHit: false };
}

/**
 * Entrada que DEVE falhar na compilação: prova que a trava do compilador
 * dispara e que a mensagem dela continua a mesma.
 */
function assertExpectedCompileFailure(
  entry: FeatureEntry,
  compileResult: ProcessResult,
): string[] {
  if (compileResult.ok) {
    return [
      `[${entry.id}] compilação deveria ter FALHADO, mas saiu com status ${compileResult.status}`,
      `Comando: ${compileResult.command}`,
      compileResult.output.trim(),
    ];
  }
  return assertIncludes(
    compileResult.output,
    entry.assertions.compileOutputIncludes ?? [],
    `[${entry.id}] compile`,
  );
}

function assertFeatureAsm(
  entry: FeatureEntry,
  asmPath: string,
): { failures: string[]; elapsedMs: number } {
  const start = process.hrtime.bigint();
  const failures: string[] = [];
  if ((entry.assertions.asmIncludes?.length ?? 0) > 0) {
    const asm = selectAsmScope(readFileSync(asmPath, "utf8"), entry, failures);
    failures.push(
      ...assertIncludes(asm, entry.assertions.asmIncludes ?? [], `[${entry.id}] asm`),
    );
    failures.push(
      ...assertExcludes(asm, entry.assertions.asmExcludes ?? [], `[${entry.id}] asm`),
    );
  } else if ((entry.assertions.asmExcludes?.length ?? 0) > 0) {
    const asm = selectAsmScope(readFileSync(asmPath, "utf8"), entry, failures);
    failures.push(
      ...assertExcludes(asm, entry.assertions.asmExcludes ?? [], `[${entry.id}] asm`),
    );
  }

  return {
    failures,
    elapsedMs: Number(process.hrtime.bigint() - start) / 1_000_000,
  };
}

async function runFeatureEntryBinary(
  entry: FeatureEntry,
  outBase: string,
): Promise<{ failures: string[]; elapsedMs: number }> {
  const start = process.hrtime.bigint();
  const failures: string[] = [];
  const runResult = await runFeatureBinaryAsync(outBase);
  const runOutput = runResult.output;
  const expectedExit = entry.assertions.exitCode ?? 0;

  if (runResult.status !== expectedExit) {
    failures.push(
      `[${entry.id}] Exit code inválido: esperado ${expectedExit}, recebido ${runResult.status}`,
    );
  }

  failures.push(
    ...assertIncludes(
      runOutput,
      entry.assertions.stdoutIncludes ?? [],
      `[${entry.id}] run`,
    ),
  );
  failures.push(
    ...assertExcludes(
      runOutput,
      entry.assertions.stdoutExcludes ?? [],
      `[${entry.id}] run`,
    ),
  );
  failures.push(
    ...assertOrdered(
      runOutput,
      entry.assertions.stdoutOrdered ?? [],
      `[${entry.id}] run`,
    ),
  );

  return {
    failures,
    elapsedMs: Number(process.hrtime.bigint() - start) / 1_000_000,
  };
}

async function runFeatureEntry(
  entry: FeatureEntry,
  compileCache: CompileCache,
  compileLinkRequirements: CompileLinkRequirements,
): Promise<MatrixResult> {
  const totalStart = process.hrtime.bigint();
  const failures: string[] = [];
  const logs: string[] = [];
  let compileMs = 0;
  let runMs = 0;
  let asmAssertMs = 0;
  let cacheHit = false;
  const linkRequired =
    compileLinkRequirements.get(createCompileCacheKey(entry)) ??
    (entry.mode === "run");
  // Chave = estado do que a compilação deste fixture leu da última vez
  // (rastreio), não o repositório inteiro: ver scripts/check-compiler-cache.ts.
  const compileInput = createPersistentCompileCacheInput(entry, linkRequired);
  const resultInput = { entry, linkRequired };
  const hit = CACHE.lookupTraced<CachedMatrixResult>(compileInput, resultInput);
  const cached = hit?.value ?? null;
  // Auditoria: um acerto sorteado roda de verdade e é comparado.
  const auditing = cached !== null && (CACHE.verify || CACHE.sampleAudit(matrixEntryTotal));
  if (cached && !auditing) {
    return {
      entry,
      failures: [],
      logs: cached.logs,
      timing: {
        entryId: entry.id,
        fixture: entry.fixture,
        compileMs: 0,
        runMs: 0,
        asmAssertMs: 0,
        totalMs: Number(process.hrtime.bigint() - totalStart) / 1_000_000,
        cacheHit: true,
      },
    };
  }

  let compiled: CompiledArtifact | null = null;
  let outputKey: string | null = null;
  try {
    const cachedCompile = getCompiledArtifact(
      entry,
      compileCache,
      compileLinkRequirements,
    );
    cacheHit = cachedCompile.cacheHit;
    let artifact = await cachedCompile.promise;
    const expectsCompileFailure = entry.assertions.compileFails === true;

    if (!expectsCompileFailure && cacheHit && !artifact.compileResult.ok) {
      artifact = await compileFeatureEntry(
        entry,
        resolve(workdir, `matrix-retry-${entry.id}`),
        compileLinkRequirements.get(createCompileCacheKey(entry)) ??
          (entry.mode === "run"),
      );
      cacheHit = false;
    }
    compiled = artifact;

    compileMs = cacheHit ? 0 : artifact.compileResult.elapsedMs;
    if (expectsCompileFailure) {
      failures.push(...assertExpectedCompileFailure(entry, artifact.compileResult));
    } else if (!artifact.compileResult.ok) {
      failures.push(
        `[${entry.id}] Falha de compilação`,
        `Comando: ${artifact.compileResult.command}`,
        `Status: ${artifact.compileResult.status}`,
        artifact.compileResult.output.trim(),
      );
    } else {
      const asmResult = assertFeatureAsm(entry, artifact.asmPath);
      asmAssertMs = asmResult.elapsedMs;
      failures.push(...asmResult.failures);

      if (entry.mode === "run") {
        // Mesmo asm e mesmo link de uma execução que passou: o binário faz o
        // mesmo; não executar de novo (exceto na auditoria).
        outputKey = artifact.tracePath
          ? CACHE.outputKey(resultInput, {
              tracePath: artifact.tracePath,
              asmPath: artifact.asmPath,
              outBase: artifact.outBase,
              compileOutput: artifact.compileResult.output,
            })
          : null;
        const sameOutput =
          outputKey && !auditing ? CACHE.readOutput<CachedMatrixResult>(outputKey) : null;
        if (!sameOutput) {
          const runResult = await runFeatureEntryBinary(entry, artifact.outBase);
          runMs = runResult.elapsedMs;
          failures.push(...runResult.failures);
        }
      }

      if (entry.mode === "compile") {
        const expectedExit = entry.assertions.exitCode ?? 0;
        if (expectedExit !== 0) {
          failures.push(
            `[${entry.id}] mode=compile não suporta exitCode diferente de 0`,
          );
        }
      }
    }
  } catch (error) {
    failures.push(
      `[${entry.id}] Erro inesperado`,
      error instanceof Error ? error.stack ?? error.message : String(error),
    );
  }

  if (!failures.some((failure) => failure.startsWith(`[${entry.id}]`))) {
    logs.push(`  - ${entry.id}: OK`);
  }
  if (auditing && hit) {
    // O cache dizia OK com estes logs para este mesmo estado; a execução real
    // falhou ou deu outros logs: rastreio incompleto (algo que o binário lê ao
    // rodar?) ou teste instável. Apaga a entrada e o "mesma saída" deste asm
    // (senão a próxima execução esconderia a mesma divergência).
    const diverged = failures.length > 0 || JSON.stringify(hit.value.logs) !== JSON.stringify(logs);
    if (diverged) {
      CACHE.forget("result", hit.key);
      if (outputKey) CACHE.forget("output", outputKey);
      if (!CACHE.verify) CACHE.stats.auditDiverged += 1;
      failures.push(
        `[${entry.id}] auditoria do cache: o cache tinha OK para este mesmo estado e a execução real ${failures.length > 0 ? "falhou" : "deu outros logs"} (entrada apagada; rastreio incompleto ou teste instável)`,
      );
    }
  }
  if (failures.length === 0 && outputKey) {
    CACHE.writeOutput<CachedMatrixResult>(outputKey, {
      entryId: entry.id,
      fixture: entry.fixture,
      compileMs,
      runMs,
      asmAssertMs,
      logs,
    });
  }
  // Custo marginal desta entrada (compilação compartilhada na mesma execução conta 0).
  if (compiled) CACHE.recordMs(entry.id, compileMs + runMs);
  if (failures.length === 0 && compiled?.tracePath) {
    CACHE.storeTraced<CachedMatrixResult>(
      compileInput,
      resultInput,
      { tracePath: compiled.tracePath, startedAtMs: compiled.startedAtMs },
      {
        entryId: entry.id,
        fixture: entry.fixture,
        compileMs,
        runMs,
        asmAssertMs,
        logs,
      },
    );
  }

  return {
    entry,
    failures,
    logs,
    timing: {
      entryId: entry.id,
      fixture: entry.fixture,
      compileMs,
      runMs,
      asmAssertMs,
      totalMs: Number(process.hrtime.bigint() - totalStart) / 1_000_000,
      cacheHit,
    },
  };
}

async function runFeatureChecks(entries: FeatureEntry[]): Promise<string[]> {
  const failures: string[] = [];
  const compileCache: CompileCache = new Map();
  const compileLinkRequirements = createCompileLinkRequirements(entries);
  matrixCompileArtifactId = 0;
  lastMatrixTimings = [];
  lastMatrixConcurrency = Math.min(MATRIX_CONCURRENCY, entries.length);

  console.log(
    `[check-compiler] Executando matriz de features (${entries.length} itens, concorrência ${lastMatrixConcurrency})...`,
  );

  const results = new Array<MatrixResult>(entries.length);
  // As mais lentas da última execução real primeiro (desconhecida = nova =
  // primeiro): a cauda não fica esperando uma de 30 s começar por último.
  // Acerto de cache termina na hora, então a ordem só pesa nos erros.
  matrixEntryTotal = entries.length;
  const expected = entries.map((entry) => CACHE.expectedMs(entry.id) ?? Number.POSITIVE_INFINITY);
  const order = entries.map((_, index) => index).sort((a, b) => expected[b]! - expected[a]! || a - b);
  // O assembly de uma tela passa de 70 MB e a matriz inteira de 40 GB: o que uma compilação escreveu sai do disco
  // quando a última entrada que a usa termina, e não no fim da matriz.
  const waiting = new Map<string, number>();
  for (const entry of entries) {
    const key = createCompileCacheKey(entry);
    waiting.set(key, (waiting.get(key) ?? 0) + 1);
  }
  const release = async (entry: FeatureEntry): Promise<void> => {
    const key = createCompileCacheKey(entry);
    const left = (waiting.get(key) ?? 1) - 1;
    waiting.set(key, left);
    if (left > 0) return;
    const artifact = await compileCache.get(key)?.catch(() => null);
    const names = [`matrix-retry-${entry.id}`, ...(artifact ? [basename(artifact.outBase)] : [])];
    for (const file of readdirSync(workdir)) {
      if (names.some((name) => file === name || file.startsWith(`${name}.`))) rmSync(resolve(workdir, file), { recursive: true, force: true });
    }
  };
  let nextIndex = 0;
  const workerCount = Math.max(1, lastMatrixConcurrency);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const slot = nextIndex;
        nextIndex += 1;
        if (slot >= order.length) return;
        const index = order[slot]!;
        results[index] = await runFeatureEntry(
          entries[index]!,
          compileCache,
          compileLinkRequirements,
        );
        await release(entries[index]!);
      }
    }),
  );

  for (const result of results) {
    for (const log of result.logs) console.log(log);
    failures.push(...result.failures);
    lastMatrixTimings.push(result.timing);
  }

  return failures;
}

function isTsNativeUiEntry(entry: FeatureEntry): boolean {
  return (
    entry.fixture.startsWith("fixtures/checks/ts-native-ui/") ||
    entry.id.startsWith("ts_native_ui") ||
    entry.id.startsWith("tsx_generic")
  );
}

function isQuickCoverageEntry(entry: FeatureEntry): boolean {
  return entry.quick === true;
}

function isQuickFastEntry(entry: FeatureEntry): boolean {
  return entry.quick === true && entry.quickTier === "fast";
}

function isChangedFixtureEntry(entry: FeatureEntry): boolean {
  const changedFiles = readChangedFiles();
  if (changedFiles.length === 0) return false;
  return changedFiles.includes(entry.fixture);
}

function shouldSelectMatrixEntry(entry: FeatureEntry): boolean {
  if (entry.status === "unsupported") return false;
  if (MODE === "quick") {
    const selectedByPolicy =
      QUICK_POLICY === "coverage"
        ? isQuickCoverageEntry(entry)
        : isQuickFastEntry(entry) || isChangedFixtureEntry(entry);
    if (!selectedByPolicy) return false;
  }
  if (ARGS.featureIds && !ARGS.featureIds.has(entry.id)) return false;
  if (ARGS.domain === "ts-native-ui") return isTsNativeUiEntry(entry);
  if (ARGS.domain === "ts-native") return !isTsNativeUiEntry(entry);
  return true;
}

function sumTimings(
  timings: MatrixTiming[],
  select: (timing: MatrixTiming) => number,
): number {
  return timings.reduce((total, timing) => total + select(timing), 0);
}

function formatCacheKind(kind: string): string {
  const stats = CACHE.stats.byKind[kind] ?? { hits: 0, misses: 0, writes: 0 };
  return `${kind}:h=${stats.hits}/m=${stats.misses}/w=${stats.writes}`;
}

function printProfileSummary(entries: FeatureEntry[]): void {
  if (!PROFILE) return;

  console.log("\n[check-compiler] PERFIL");
  if (ARGS.requestedDomain === "auto" && lastAutoDomainResolution) {
    const auto = lastAutoDomainResolution;
    console.log(
      `[check-compiler]   domínio auto: ${auto.domain} (${auto.reason}; arquivos=${auto.changedFiles}, shared=${auto.shared}, ts-native=${auto.tsNative}, ts-native-ui=${auto.tsNativeUi}, não classificados=${auto.unclassified})`,
    );
  }

  if (stageTimings.length > 0) {
    console.log("[check-compiler]   etapas:");
    for (const timing of stageTimings) {
      console.log(
        `[check-compiler]     - ${timing.label}: ${formatDuration(timing.elapsedMs)}`,
      );
    }
  }

  if (lastMatrixTimings.length === 0) return;

  const cacheHits = lastMatrixTimings.filter((timing) => timing.cacheHit).length;
  const cacheMisses = lastMatrixTimings.length - cacheHits;
  console.log(
    `[check-compiler]   cache persistente: ${CACHE.enabled ? "on" : "off"}, verify=${CACHE.verify ? "on" : "off"}, hits=${CACHE.stats.hits}, misses=${CACHE.stats.misses}, writes=${CACHE.stats.writes}, repoHash=${formatDuration(CACHE.stats.repoHashMs)}, deps=${formatDuration(CACHE.stats.depsMs)}, instáveis=${CACHE.stats.unstable}, sem rastreio=${CACHE.stats.untraced}, auditados=${CACHE.stats.audited}, auditoria divergiu=${CACHE.stats.auditDiverged} (${CACHE.dir})`,
  );
  console.log(
    `[check-compiler]   cache tipos: ${[
      formatCacheKind("matrix"),
      formatCacheKind("ai"),
      formatCacheKind("result"),
      formatCacheKind("unit"),
      formatCacheKind("cli-unit"),
      formatCacheKind("deps"),
      formatCacheKind("output"),
    ].join(", ")}`,
  );
  console.log(
    `[check-compiler]   matriz: entradas=${entries.length}, concorrência=${lastMatrixConcurrency}, cache hits=${cacheHits}, cache misses=${cacheMisses}`,
  );
  if (MODE === "quick") {
    console.log(`[check-compiler]   quick policy: ${QUICK_POLICY}`);
  }
  console.log(
    `[check-compiler]   matriz totais: compile=${formatDuration(sumTimings(lastMatrixTimings, (t) => t.compileMs))}, run=${formatDuration(sumTimings(lastMatrixTimings, (t) => t.runMs))}, asm=${formatDuration(sumTimings(lastMatrixTimings, (t) => t.asmAssertMs))}, entries=${formatDuration(sumTimings(lastMatrixTimings, (t) => t.totalMs))}`,
  );
  console.log("[check-compiler]   top 20 fixtures lentas:");
  for (const timing of [...lastMatrixTimings]
    .sort((left, right) => right.totalMs - left.totalMs)
    .slice(0, 20)) {
    console.log(
      `[check-compiler]     - ${timing.entryId}: total=${formatDuration(timing.totalMs)}, compile=${formatDuration(timing.compileMs)}, run=${formatDuration(timing.runMs)}, asm=${formatDuration(timing.asmAssertMs)}, cache=${timing.cacheHit ? "hit" : "miss"} (${timing.fixture})`,
    );
  }
}

function runOptimizerPerfChecks(): string[] {
  console.log("[check-compiler] Executando benchmark de optimizer...");
  const res = runCommand("bun", ["run", "scripts/compiler/check-optimizer-perf.ts"]);
  if (res.ok) {
    console.log("[check-compiler] Optimizer perf: OK");
    return [];
  }
  return [
    "Falha no gate de performance do optimizer (check-optimizer-perf.ts)",
    `Comando: ${res.command}`,
    `Status: ${res.status}`,
    res.output.trim(),
  ];
}

function runOptimizerBaselineChecks(): string[] {
  console.log("[check-compiler] Validando baseline canônica do optimizer...");
  const res = runCommand("bun", ["run", "scripts/compiler/check-optimizer-baseline.ts"]);
  if (res.ok) {
    console.log("[check-compiler] Optimizer baseline: OK");
    return [];
  }
  return [
    "Falha no gate de baseline do optimizer (check-optimizer-baseline.ts)",
    `Comando: ${res.command}`,
    `Status: ${res.status}`,
    res.output.trim(),
  ];
}

function runDateParityChecks(): string[] {
  console.log("[check-compiler] Executando paridade de native:date...");
  const res = runCommand("bun", ["run", "scripts/compiler/check-date-parity.ts"]);
  if (res.ok) {
    console.log("[check-compiler] Date parity: OK");
    return [];
  }
  return [
    "Falha no gate de paridade de native:date (check-date-parity.ts)",
    `Comando: ${res.command}`,
    `Status: ${res.status}`,
    res.output.trim(),
  ];
}

async function main(): Promise<void> {
  const shouldRun = (stage: StageId): boolean => ARGS.enabledStages.has(stage);
  if (ARGS.requestedDomain === "auto") {
    console.log(`[check-compiler] Domínio auto resolvido para ${ARGS.domain}`);
  }
  let entries: FeatureEntry[] = [];
  if (shouldRun("matrix")) {
    const matrix = parseMatrix();
    entries = matrix.features.filter(shouldSelectMatrixEntry);

    if (entries.length === 0) {
      if (ARGS.featureIds && ARGS.featureIds.size > 0) {
        fail(
          `Nenhuma feature da matriz corresponde ao filtro --features (${[
            ...ARGS.featureIds,
          ].join(", ")})`,
        );
      }
      fail(`Nenhuma feature selecionada para modo "${MODE}"`);
    }
  }

  const failures: string[] = [];
  if (shouldRun("ai")) failures.push(...(await runStage("guardrails de IA", runAiChecks)));
  if (shouldRun("unit")) {
    failures.push(
      ...(await runStage("testes unitários do compilador", () =>
        runUnitTests(ARGS.domain),
      )),
    );
  }
  if (shouldRun("cli-unit")) {
    failures.push(...(await runStage("testes do @meedwire/ts-native", runCliUnitTests)));
  }
  if (MODE === "full" && shouldRun("performance-precision")) {
    failures.push(
      ...(await runStage("native:performance precisão", runPerformancePrecisionChecks)),
    );
  }
  if (MODE === "full" && shouldRun("json-stringify-perf")) {
    failures.push(
      ...(await runStage("native:json stringify benchmark", runNativeJsonPerfCheck)),
    );
  }
  if (MODE === "full" && shouldRun("json-parse-perf")) {
    failures.push(
      ...(await runStage("native:json parse benchmark", runNativeJsonParsePerfCheck)),
    );
  }
  if (shouldRun("matrix")) {
    failures.push(
      ...(await runStage("matriz de features", () => runFeatureChecks(entries))),
    );
  }
  if (MODE === "full" && shouldRun("optimizer-perf")) {
    failures.push(
      ...(await runStage("optimizer benchmark", runOptimizerPerfChecks)),
    );
  }
  if (MODE === "full" && shouldRun("optimizer-baseline")) {
    failures.push(
      ...(await runStage("optimizer baseline", runOptimizerBaselineChecks)),
    );
  }
  if (MODE === "full" && shouldRun("date-parity")) {
    failures.push(
      ...(await runStage("native:date paridade", runDateParityChecks)),
    );
  }

  if (WARM_POOL) {
    WARM_POOL.close();
    console.log(
      `[check-compiler] compilador quente: ${WARM_POOL.served} compilações nos workers, ${WARM_POOL.fallbacks} caíram para o processo novo`,
    );
  }
  rmSync(workdir, { recursive: true, force: true });
  printProfileSummary(entries);
  if (CACHE.enabled) {
    console.log(
      `[check-compiler] cache: ${CACHE.finish()}; auditados ${CACHE.stats.audited}, divergiram ${CACHE.stats.auditDiverged}; mesma saída (sem executar) ${CACHE.stats.byKind.output?.hits ?? 0}`,
    );
  }

  if (failures.length > 0) {
    console.error("\n[check-compiler] FALHAS ENCONTRADAS:");
    for (const failure of failures) {
      if (failure.length > 0) {
        console.error(`- ${failure}`);
      }
    }
    process.exit(1);
  }

  console.log(
    `\n[check-compiler] SUCESSO (${MODE}${MODE === "quick" ? `/${QUICK_POLICY}` : ""}): etapas [${[...ARGS.enabledStages].join(
      ", ",
    )}], domínio ${ARGS.domain}${shouldRun("matrix") ? `, ${entries.length} feature(s)` : ""} em ${basename(workdir)}`,
  );
}

await main();
