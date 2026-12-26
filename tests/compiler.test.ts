import { expect, setDefaultTimeout, test } from "bun:test";
import {
  compile,
  compileToAssembly,
  createCompilerSession,
  lowerExpression,
  lowerStatement,
} from "../packages/ts-native-compiler/src/index.ts";
import { featureRegistry } from "../packages/ts-native-compiler/src/features/registry.ts";
import {
  collectRouterRouteFiles,
  locateRouterAppDirFromSeed,
} from "../packages/ts-native-compiler/src/features/router/routeDiscovery.ts";
import { verifyMirProgram } from "../packages/ts-native-compiler/src/optimizer/verify.ts";
import {
  validateFeatureContractsOnDisk,
  validateFeatureContractsState,
  type FeatureContract,
} from "../scripts/feature-contracts.ts";
import { listCacheRelevantFiles } from "../scripts/check-compiler-cache.ts";
import { spawnSync } from "child_process";
import ts from "typescript";
import { resolve, join, dirname } from "path";
import {
  mkdirSync,
  mkdtempSync,
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { spawn, spawnSync } from "child_process";
import { loadVirtualModules } from "../packages/ts-native-compiler/src/pipeline/virtual-modules.ts";
import { createNativeTsCompilerOptions } from "../packages/ts-native-compiler/src/pipeline/compiler-options.ts";
import { createWorkspaceAwareCompilerHost } from "../packages/ts-native-compiler/src/pipeline/workspace-modules.ts";
import { libSourceFileCacheStats } from "../packages/ts-native-compiler/src/pipeline/lib-source-cache.ts";
import { createRequire } from "module";
import type { LoweringContext } from "../packages/ts-native-compiler/src/parser/lower.ts";
import { moduleLexicalState } from "../packages/ts-native-compiler/src/parser/lexical-scopes.ts";
import { collectTsNativeStrongDiagnostics } from "../packages/ts-native-compiler/src/strict/native-strong.ts";
import { emitProgram } from "../packages/ts-native-compiler/src/llvm/emitter/program.ts";
import { build as buildAssembly } from "../packages/ts-native-asm/src/index.ts";

const ROOT = resolve(import.meta.dir, "..");

// Só para um programa que não termina: quase todo teste compila, e um limite curto mede a carga da máquina, não o compilador.
setDefaultTimeout(180_000);

const COMPILER_TEST_PROFILE_ENABLED = process.env.NTSC_COMPILER_TEST_PROFILE === "1";
const CLI_COMPILE_PROFILE_LIMIT = 20;
const COMPILER_TEST_SESSION = createCompilerSession();
const cliCompileProfileEntries: {
  durationMs: number;
  entry: string;
  extraArgs: string[];
  status: number;
}[] = [];

interface CliCompileOptions {
  link?: boolean;
}

interface ProcessOutput {
  status: number;
  output: string;
}

interface FixtureRunCase {
  name: string;
  entry: string;
  done: string;
  tempPrefix: string;
}

interface FixtureRunCaseResult {
  name: string;
  done: string;
  compileResult: ProcessOutput;
  runResult: ProcessOutput;
}

function recordCliCompileProfile(
  entry: string,
  extraArgs: string[],
  durationMs: number,
  status: number,
): void {
  if (!COMPILER_TEST_PROFILE_ENABLED) return;
  cliCompileProfileEntries.push({ durationMs, entry, extraArgs, status });
  cliCompileProfileEntries.sort((a, b) => b.durationMs - a.durationMs);
  cliCompileProfileEntries.length = Math.min(
    cliCompileProfileEntries.length,
    CLI_COMPILE_PROFILE_LIMIT,
  );
}

if (COMPILER_TEST_PROFILE_ENABLED) {
  process.on("exit", () => {
    if (cliCompileProfileEntries.length === 0) return;
    const lines = ["[compiler.test] Top 20 compilações CLI mais lentas:"];
    for (const [index, entry] of cliCompileProfileEntries.entries()) {
      const args = entry.extraArgs.length > 0 ? ` args=${entry.extraArgs.join(" ")}` : "";
      lines.push(
        `${index + 1}. ${entry.durationMs.toFixed(1)}ms status=${entry.status} entry=${entry.entry}${args}`,
      );
    }
    console.error(lines.join("\n"));
  });
}

function createLoweringContext(sourceFile: ts.SourceFile): LoweringContext {
  return {
    sourceFile,
    hoistedFunctions: [],
    state: {
      nextArrowId: 0,
      nextEnvId: 0,
      capturedVars: new Set<string>(),
    },
    scopes: [new Set<string>()],
    lexical: moduleLexicalState(),
  } as LoweringContext;
}

function createTempEntry(source: string, fileName = "entry.ts"): { dir: string; entry: string } {
  const dir = mkdtempSync(join(tmpdir(), "ntsc-compiler-test-"));
  const entry = join(dir, fileName);
  writeFileSync(entry, source, "utf8");
  return { dir, entry };
}

function createTempProject(
  files: Record<string, string>,
  entryRel: string,
): { dir: string; entry: string } {
  const dir = mkdtempSync(join(tmpdir(), "ntsc-compiler-test-project-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSync(resolve(abs, ".."), { recursive: true });
    writeFileSync(abs, content, "utf8");
  }
  return {
    dir,
    entry: join(dir, entryRel),
  };
}

function compileArgsForCli(
  entry: string,
  output: string,
  extraArgs: string[],
  options: CliCompileOptions = {},
): string[] {
  const args = ["run", "cli.ts", "compile", entry, "-o", output, ...extraArgs];
  if (options.link === false) args.push("--no-link");
  return args;
}

function parseCompileTestArgs(extraArgs: string[]): {
  artifactMode: "executable" | "shared";
  format: "macho" | "elf";
  optLevel: "O0" | "O1" | "O2";
  platform: "darwin" | "linux" | "android";
} {
  const readArg = (name: string): string | null => {
    const inline = extraArgs.find((arg) => arg.startsWith(`${name}=`));
    if (inline) return inline.slice(name.length + 1);
    const index = extraArgs.indexOf(name);
    return index >= 0 ? extraArgs[index + 1] ?? null : null;
  };
  const platform =
    readArg("--platform") ??
    (process.platform === "darwin" ? "darwin" : "linux");
  const artifactMode = readArg("--artifact") ?? "executable";
  const optLevel =
    extraArgs.find((arg) => /^-O[0-2]$/.test(arg))?.slice(1) ??
    readArg("--opt-level") ??
    "O0";
  const format = readArg("--format") ?? (platform === "darwin" ? "macho" : "elf");
  if (artifactMode !== "executable" && artifactMode !== "shared") {
    throw new Error(`Invalid test artifact mode: ${artifactMode}`);
  }
  if (platform !== "darwin" && platform !== "linux" && platform !== "android") {
    throw new Error(`Invalid test platform: ${platform}`);
  }
  if (format !== "macho" && format !== "elf") {
    throw new Error(`Invalid test format: ${format}`);
  }
  if (optLevel !== "O0" && optLevel !== "O1" && optLevel !== "O2") {
    throw new Error(`Invalid test opt-level: ${optLevel}`);
  }
  return { artifactMode, format, optLevel, platform };
}

function compileInProcess(
  entry: string,
  output: string,
  extraArgs: string[] = [],
  options: CliCompileOptions = {},
): ProcessOutput {
  const start = COMPILER_TEST_PROFILE_ENABLED ? performance.now() : 0;
  const parsed = parseCompileTestArgs(extraArgs);
  const result = compileToAssembly(
    {
      entry,
      output,
      arch: process.arch === "arm64" ? "arm64" : "x86_64",
      optLevel: parsed.optLevel,
      artifactMode: parsed.artifactMode,
      platform: parsed.platform,
      format: parsed.format,
    },
    COMPILER_TEST_SESSION,
  );
  const diagnostics = result.diagnostics.map((diagnostic) => diagnostic.formatted);
  if (!result.success) {
    if (COMPILER_TEST_PROFILE_ENABLED) {
      recordCliCompileProfile(entry, extraArgs, performance.now() - start, 1);
    }
    return {
      status: 1,
      output: `${diagnostics.join("\n")}${diagnostics.length > 0 ? "\n" : ""}Compilation failed\n`,
    };
  }

  const asmPath = output.endsWith(".s") ? output : `${output}.s`;
  const binPath = output.endsWith(".s") ? output.replace(/\.s$/, "") : output;
  mkdirSync(dirname(asmPath), { recursive: true });
  writeFileSync(asmPath, result.assembly, "utf8");

  const hostPlatform = process.platform === "darwin" ? "darwin" : "linux";
  const hostFormat = hostPlatform === "darwin" ? "macho" : "elf";
  if (
    options.link === false ||
    parsed.platform !== hostPlatform ||
    parsed.format !== hostFormat
  ) {
    if (COMPILER_TEST_PROFILE_ENABLED) {
      recordCliCompileProfile(entry, extraArgs, performance.now() - start, 0);
    }
    return { status: 0, output: `Built assembly: ${asmPath}\n` };
  }

  const clangArgs =
    parsed.artifactMode === "shared"
      ? ["-shared", "-o", binPath, asmPath]
      : ["-nostdlib", "-o", binPath, asmPath];
  if (parsed.artifactMode !== "shared" && process.platform === "darwin") {
    clangArgs.splice(1, 0, "-lSystem");
  }
  const clang = spawnSync("clang", clangArgs, {
    encoding: "utf8",
  });
  const status = clang.status ?? -1;
  if (COMPILER_TEST_PROFILE_ENABLED) {
    recordCliCompileProfile(entry, extraArgs, performance.now() - start, status);
  }
  return {
    status,
    output: `${clang.stdout ?? ""}${clang.stderr ?? ""}${status === 0 ? `Built: ${binPath}\n` : "Link failed\n"}`,
  };
}

function compileWithCli(
  entry: string,
  output: string,
  extraArgs: string[] = [],
  options: CliCompileOptions = {},
): ProcessOutput {
  const start = COMPILER_TEST_PROFILE_ENABLED ? performance.now() : 0;
  const proc = spawnSync(
    "bun",
    compileArgsForCli(entry, output, extraArgs, options),
    {
      cwd: resolve(ROOT),
      encoding: "utf8",
    },
  );
  const status = proc.status ?? -1;
  if (COMPILER_TEST_PROFILE_ENABLED) {
    recordCliCompileProfile(entry, extraArgs, performance.now() - start, status);
  }
  return {
    status,
    output: `${proc.stdout ?? ""}${proc.stderr ?? ""}`,
  };
}

function compileAsmInProcess(
  entry: string,
  output: string,
  extraArgs: string[] = [],
): ProcessOutput {
  return compileInProcess(entry, output, extraArgs, { link: false });
}

function runProcess(command: string, args: string[]): Promise<ProcessOutput> {
  return new Promise((resolveProcess) => {
    const proc = spawn(command, args, {
      cwd: resolve(ROOT),
      stdio: ["ignore", "pipe", "pipe"],
    });
    const chunks: Buffer[] = [];
    proc.stdout.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    proc.stderr.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    proc.on("close", (status) => {
      resolveProcess({
        status: status ?? -1,
        output: Buffer.concat(chunks).toString("utf8"),
      });
    });
    proc.on("error", (error) => {
      resolveProcess({
        status: -1,
        output: error instanceof Error ? error.message : String(error),
      });
    });
  });
}

async function compileWithCliAsync(
  entry: string,
  output: string,
  extraArgs: string[] = [],
  options: CliCompileOptions = {},
): Promise<ProcessOutput> {
  const start = COMPILER_TEST_PROFILE_ENABLED ? performance.now() : 0;
  const result = await runProcess(
    "bun",
    compileArgsForCli(entry, output, extraArgs, options),
  );
  if (COMPILER_TEST_PROFILE_ENABLED) {
    recordCliCompileProfile(entry, extraArgs, performance.now() - start, result.status);
  }
  return result;
}

async function runBinaryAsync(binPath: string): Promise<ProcessOutput> {
  return runProcess(binPath, []);
}

async function compileAndRunFixtureCase(
  fixture: FixtureRunCase,
): Promise<FixtureRunCaseResult> {
  const dir = mkdtempSync(join(tmpdir(), fixture.tempPrefix));
  try {
    const output = join(dir, "out");
    const compileResult = await compileWithCliAsync(fixture.entry, output);
    const runResult =
      compileResult.status === 0
        ? await runBinaryAsync(output)
        : { status: -1, output: "" };
    return {
      name: fixture.name,
      done: fixture.done,
      compileResult,
      runResult,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function expectFixtureRunCase(result: FixtureRunCaseResult): void {
  if (result.compileResult.status !== 0) {
    throw new Error(`${result.name}: compile failed\n${result.compileResult.output}`);
  }
  if (result.runResult.status !== 0) {
    throw new Error(`${result.name}: run failed\n${result.runResult.output}`);
  }
  expect(result.runResult.output).toContain(result.done);
}

function compileFixture(relPath: string, extraArgs: string[] = []): {
  dir: string;
  status: number;
  output: string;
} {
  const dir = mkdtempSync(join(tmpdir(), "ntsc-class-suite-"));
  const entry = resolve(ROOT, relPath);
  const output = join(dir, "out");
  const result = compileWithCli(entry, output, extraArgs);
  return { dir, ...result };
}

function createTempAndroidJniHelloEntry(): { dir: string; entry: string } {
  return createTempEntry(
    `
      import { foreign } from "native:ffi";
      import { jni, type JNIEnv, type JInt, type ObjectRef } from "native:jni";

      const jniTable = foreign.table("jni", { receiver: 0 });
      const GetVersion = jniTable.fn<(env: JNIEnv) => number>("GetVersion");

      @jni.class("dev.nativets.directhello.MainActivity")
      export class MainActivityBindings {
        @jni.method({ args: "explicit" })
        static nativeJniVersion(env: JNIEnv, _thiz: ObjectRef): JInt {
          return GetVersion(env) as JInt;
        }

        @jni.method()
        static nativeMessage(): string {
          return "Olá mundo";
        }

        @jni.method()
        static nativeEcho(message: string): string {
          return message;
        }
      }
    `,
    "native.ts",
  );
}

function collectStrictDiagnosticsForFixture(relPath: string): string[] {
  const file = resolve(ROOT, relPath);
  const program = ts.createProgram([file], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    strict: true,
  });
  const source = program.getSourceFile(file);
  return collectTsNativeStrongDiagnostics({
    program,
    sources: source ? [source] : [],
  });
}

function runBinary(binPath: string): { status: number; output: string } {
  const proc = spawnSync(binPath, [], {
    cwd: resolve(ROOT),
    encoding: "utf8",
  });
  return {
    status: proc.status ?? -1,
    output: `${proc.stdout ?? ""}${proc.stderr ?? ""}`,
  };
}

function stripAnsi(output: string): string {
  return output.replace(/\x1b\[[0-9;]*m/g, "");
}

const FIXTURES_CHECKS_ROOT = ["fixtures", "checks"].join("/");
const FIXTURES_LABS_NATIVE_FFI_ROOT = ["fixtures", "labs", "native-ffi"].join("/");

function buildCheckFixtureIndex(rootRel: string): Map<string, string> {
  const rootAbs = resolve(ROOT, rootRel);
  const index = new Map<string, string>();
  const duplicates = new Set<string>();
  const visit = (dirAbs: string, dirRel: string): void => {
    for (const entry of readdirSync(dirAbs, { withFileTypes: true })) {
      const nextAbs = join(dirAbs, entry.name);
      const nextRel = `${dirRel}/${entry.name}`;
      if (entry.isDirectory()) {
        visit(nextAbs, nextRel);
        continue;
      }
      if (!entry.isFile()) continue;
      if (duplicates.has(entry.name)) continue;
      const current = index.get(entry.name);
      if (current) {
        index.delete(entry.name);
        duplicates.add(entry.name);
        continue;
      }
      index.set(entry.name, nextRel);
    }
  };
  visit(rootAbs, rootRel);
  return index;
}

const CHECK_FIXTURE_INDEX = buildCheckFixtureIndex(FIXTURES_CHECKS_ROOT);

function checkFixture(name: string): string {
  return CHECK_FIXTURE_INDEX.get(name) ?? `${FIXTURES_CHECKS_ROOT}/${name}`;
}

function checkFixtureNested(...segments: string[]): string {
  return `${FIXTURES_CHECKS_ROOT}/${segments.join("/")}`;
}

function countMallocCalls(asm: string): number {
  return (asm.match(/bl _malloc|callq _malloc/g) ?? []).length;
}

function countProgramMallocCalls(asm: string): number {
  const mainIndex = asm.indexOf("\n_main:");
  const programAsm = mainIndex >= 0 ? asm.slice(mainIndex) : asm;
  const helperMatch = programAsm.match(/\n\s*\.globl _ntsc_/);
  const relevantAsm =
    helperMatch && helperMatch.index !== undefined
      ? programAsm.slice(0, helperMatch.index)
      : programAsm;
  return countMallocCalls(relevantAsm);
}

test("feature registry mantém ordem canônica e inclui features nativas base", () => {
  const ids = featureRegistry.map((feature) => feature.id);
  expect(ids.slice(0, 7)).toEqual([
    "native:gc",
    "native:test",
    "native:performance",
    "native:map",
    "native:set",
    "native:time",
    "native:string",
  ]);
  expect(ids.indexOf("native:gc")).toBeLessThan(ids.indexOf("native:json"));
  expect(ids).toContain("native:console");
  expect(ids).toContain("native:objects");
  expect(ids).toContain("native:ffi");
});

test("compiler index usa featureRegistry", () => {
  const indexPath = resolve(ROOT, "packages/ts-native-compiler/src/index.ts");
  const content = readFileSync(indexPath, "utf8");
  expect(content).toContain("featureRegistry");
  expect(content).not.toMatch(/\bstate\.feature\.id\s*===/);
});

test("compiler options evitam tipos ambientais fora do runtime nativo", () => {
  const { dir, entry } = createTempEntry(
    'import { console } from "native:console";\nconsole.log("hello");\n',
  );
  try {
    const compilerOptions = createNativeTsCompilerOptions();
    const nativeTypesRoot = resolve(ROOT, "packages/ts-native-types/index.d.ts");
    const program = ts.createProgram(
      [entry, nativeTypesRoot],
      compilerOptions,
      createWorkspaceAwareCompilerHost({
        compilerOptions,
        projectRoot: resolve(ROOT),
      }),
    );
    const sourceFiles = program.getSourceFiles().map((sourceFile) => sourceFile.fileName);

    expect(compilerOptions.lib).toEqual(["lib.es2023.d.ts", "lib.esnext.disposable.d.ts"]);
    expect(compilerOptions.types).toEqual([]);
    expect(sourceFiles.some((file) => file.endsWith("lib.es2020.d.ts"))).toBe(true);
    expect(sourceFiles.some((file) => file.endsWith("lib.dom.d.ts"))).toBe(false);
    expect(sourceFiles.some((file) => file.includes("/@types/"))).toBe(false);
    expect(sourceFiles.some((file) => file.includes("bun-types"))).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runtime manifest não depende de bindings nativos hardcoded", () => {
  const manifestPath = resolve(
    ROOT,
    "packages/ts-native-compiler/src/runtime/manifest.ts",
  );
  const content = readFileSync(manifestPath, "utf8");
  expect(content).not.toContain("nativeTestBindings");
  expect(content).not.toContain("nativePerformanceBindings");
  expect(content).not.toContain("nativeMapBindings");
  expect(content).not.toContain("nativeSetBindings");
  expect(content).not.toContain("nativeStringBindings");
});

test("bindings das features só descobrem nomes, sem builders legados", () => {
  const runtimeFiles = [
    "packages/ts-native-compiler/src/features/test/bindings.ts",
    "packages/ts-native-compiler/src/features/performance/bindings.ts",
    "packages/ts-native-compiler/src/features/map/bindings.ts",
    "packages/ts-native-compiler/src/features/set/bindings.ts",
    "packages/ts-native-compiler/src/features/time/bindings.ts",
    "packages/ts-native-compiler/src/features/string/bindings.ts",
  ];
  for (const rel of runtimeFiles) {
    const content = readFileSync(resolve(ROOT, rel), "utf8");
    expect(content).not.toContain("buildNative");
    expect(content).not.toContain("RuntimeSource(");
    expect(content).toContain("collectNative");
    expect(content).toContain("collectGlobalNative");
  }
});

test("feature contracts permanecem consistentes com registry, pastas e matriz", () => {
  const violations = validateFeatureContractsOnDisk(resolve(ROOT));
  expect(violations).toEqual([]);
});

test("guardrail detecta feature registrada sem feature.contract.json", () => {
  const contract: FeatureContract = {
    id: "native:foo",
    slug: "foo",
    registrySymbol: "nativeFooFeature",
    capability: { mode: "none" },
    docs: ["packages/ts-native-compiler/src/features/foo/README.md"],
    fixtures: [checkFixture("foo_basic.ts")],
    matrixIds: ["foo_basic"],
    tests: ["packages/ts-native-compiler/src/features/foo/foo.test.ts"],
    requiresFeatures: [],
    runtimeEntries: ["packages/ts-native-compiler/src/features/foo/runtime/index.ts"],
  };
  const violations = validateFeatureContractsState({
    contracts: [contract],
    featureIndexSlugs: ["foo"],
    registrySymbols: ["nativeFooFeature", "nativeBarFeature"],
    matrixFixtureById: new Map([["foo_basic", checkFixture("foo_basic.ts")]]),
    manifestKeys: {
      interfaceKeys: new Set(["nativeTest", "nativePerformance", "nativeMap", "nativeSet", "nativeTime", "nativeString", "dynamic"]),
      factoryKeys: new Set(["nativeTest", "nativePerformance", "nativeMap", "nativeSet", "nativeTime", "nativeString", "dynamic"]),
    },
    pathExists: () => true,
  });
  expect(
    violations.some(
      (violation) =>
        violation.rule === "feature-contract-missing-for-registry-symbol" &&
        violation.detail.includes("nativeBarFeature"),
    ),
  ).toBe(true);
});

test("guardrail bloqueia fixtures planas em fixtures/checks", () => {
  const compilerTestContent = readFileSync(resolve(ROOT, "tests/compiler.test.ts"), "utf8");
  const flatPattern = /fixtures\/checks\/[^/"'\s]+\.(?:tsx|ts)/;
  expect(compilerTestContent).not.toMatch(flatPattern);
});

test("guardrail docs evitam fixtures planas em fixtures/checks", () => {
  const files = [
    resolve(ROOT, "README.md"),
    resolve(ROOT, "packages/ts-native-compiler/src/llvm/emitter/README.md"),
  ];
  const flatPattern = /fixtures\/checks\/[^/"'\s]+\.(?:tsx|ts)/;
  for (const file of files) {
    expect(readFileSync(file, "utf8")).not.toMatch(flatPattern);
  }
});

test("guardrail bloqueia referências novas ao path legado native-ffi", () => {
  const legacyPath = ["fixtures", "native-ffi"].join("/");
  const files = [
    resolve(ROOT, "tests/compiler.test.ts"),
    resolve(ROOT, "README.md"),
    resolve(ROOT, "packages/ts-native-compiler/src/llvm/emitter/README.md"),
  ];
  for (const file of files) {
    expect(readFileSync(file, "utf8")).not.toContain(legacyPath);
  }
});

test("guardrail detecta feature incompleta sem fixture/matriz/docs válidos", () => {
  const contract: FeatureContract = {
    id: "native:foo",
    slug: "foo",
    registrySymbol: "nativeFooFeature",
    capability: { mode: "none" },
    docs: ["packages/ts-native-compiler/src/features/foo/README.md"],
    fixtures: [checkFixture("foo_basic.ts")],
    matrixIds: ["foo_basic"],
    tests: ["packages/ts-native-compiler/src/features/foo/foo.test.ts"],
    requiresFeatures: [],
    runtimeEntries: ["packages/ts-native-compiler/src/features/foo/runtime/index.ts"],
  };
  const violations = validateFeatureContractsState({
    contracts: [contract],
    featureIndexSlugs: ["foo"],
    registrySymbols: ["nativeFooFeature"],
    matrixFixtureById: new Map(),
    manifestKeys: {
      interfaceKeys: new Set(["nativeTest", "nativePerformance", "nativeMap", "nativeSet", "nativeTime", "nativeString", "dynamic"]),
      factoryKeys: new Set(["nativeTest", "nativePerformance", "nativeMap", "nativeSet", "nativeTime", "nativeString", "dynamic"]),
    },
    pathExists: () => false,
  });
  expect(violations.some((violation) => violation.rule === "feature-contract-doc-missing")).toBe(
    true,
  );
  expect(
    violations.some((violation) => violation.rule === "feature-contract-fixture-missing"),
  ).toBe(true);
  expect(violations.some((violation) => violation.rule === "feature-contract-test-missing")).toBe(
    true,
  );
  expect(
    violations.some((violation) => violation.rule === "feature-contract-matrix-id-missing"),
  ).toBe(true);
});

test("guardrail detecta capability manifest-key ausente no RuntimeCapabilityManifest", () => {
  const contract: FeatureContract = {
    id: "native:foo",
    slug: "foo",
    registrySymbol: "nativeFooFeature",
    capability: { mode: "manifest-key", key: "nativeFoo" },
    docs: ["packages/ts-native-compiler/src/features/foo/README.md"],
    fixtures: [checkFixture("foo_basic.ts")],
    matrixIds: ["foo_basic"],
    tests: ["packages/ts-native-compiler/src/features/foo/foo.test.ts"],
    requiresFeatures: [],
    runtimeEntries: ["packages/ts-native-compiler/src/features/foo/runtime/index.ts"],
  };
  const violations = validateFeatureContractsState({
    contracts: [contract],
    featureIndexSlugs: ["foo"],
    registrySymbols: ["nativeFooFeature"],
    matrixFixtureById: new Map([["foo_basic", checkFixture("foo_basic.ts")]]),
    manifestKeys: {
      interfaceKeys: new Set(["nativeTest", "nativePerformance", "nativeMap", "nativeSet", "nativeTime", "nativeString", "dynamic"]),
      factoryKeys: new Set(["nativeTest", "nativePerformance", "nativeMap", "nativeSet", "nativeTime", "nativeString", "dynamic"]),
    },
    pathExists: () => true,
  });
  expect(
    violations.some(
      (violation) =>
        violation.rule === "feature-contract-capability-manifest-key-interface",
    ),
  ).toBe(true);
  expect(
    violations.some(
      (violation) =>
        violation.rule === "feature-contract-capability-manifest-key-factory",
    ),
  ).toBe(true);
});

test("lowerStatement produz IR for para for (init; cond; update)", () => {
  const source = `
    for (let i = 0; i < 3; i++) {
      console.log(i);
    }
  `;
  const sf = ts.createSourceFile("test.ts", source, ts.ScriptTarget.Latest, true);
  const stmt = sf.statements[0]!;
  const lowered = lowerStatement(stmt, createLoweringContext(sf));
  expect(lowered).toHaveLength(1);
  expect(lowered[0]).toMatchObject({ kind: "for" });
  expect(lowered[0]).toHaveProperty("init");
  expect(lowered[0]).toHaveProperty("condition");
  expect(lowered[0]).toHaveProperty("body");
});

test("lowerStatement produz IR while para while (cond)", () => {
  const source = `
    let n = 0;
    while (n < 2) {
      n++;
    }
  `;
  const sf = ts.createSourceFile("test.ts", source, ts.ScriptTarget.Latest, true);
  const whileStmt = sf.statements.find((s) => ts.isWhileStatement(s))!;
  const lowered = lowerStatement(whileStmt, createLoweringContext(sf));
  expect(lowered).toHaveLength(1);
  expect(lowered[0]).toMatchObject({ kind: "while" });
  expect(lowered[0]).toHaveProperty("condition");
  expect(lowered[0]).toHaveProperty("body");
});

test("lowerExpression baixa typeof para IRUnary", () => {
  const source = "typeof value";
  const sf = ts.createSourceFile("test.ts", source, ts.ScriptTarget.Latest, true);
  const expr = sf.statements[0];
  expect(ts.isExpressionStatement(expr)).toBe(true);
  if (!ts.isExpressionStatement(expr)) throw new Error("expected expression statement");
  const lowered = lowerExpression(
    expr.expression,
    createLoweringContext(sf),
  );
  expect(lowered).toMatchObject({
    kind: "Unary",
    op: "typeof",
    operand: { kind: "Identifier", name: "value" },
  });
});

test("typeof compila e executa no Value model canônico", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    function sample(): number {
      return 1;
    }

    const objectValue = { x: 1 };
    const arrayValue = [1, 2];
    const stringValue = "hello";
    const numberValue = 1 / 2;
    const booleanValue = true;

    describe("typeof", () => {
      it("classifica valores canônicos", () => {
        expect(typeof undefined).toBe("undefined");
        expect(typeof null).toBe("object");
        expect(typeof booleanValue).toBe("boolean");
        expect(typeof numberValue).toBe("number");
        expect(typeof stringValue).toBe("string");
        expect(typeof objectValue).toBe("object");
        expect(typeof arrayValue).toBe("object");
        expect(typeof sample).toBe("function");
        console.log("TYPEOF_VALUE_MODEL_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileInProcess(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("TYPEOF_VALUE_MODEL_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:test com alias compila e injeta runtime de teste", () => {
  const { dir, entry } = createTempEntry(`
    import { console as c } from "native:console";
    import { describe as d, it as t, expect as e } from "native:test";

    d("suite", () => {
      t("pass", () => {
        e(1 + 1).toBe(2);
        c.log("OK_ALIAS");
      });
    });
  `);
  try {
    const result = compile({ entry });
    expect(result.success).toBe(true);
    expect(result.ir).toContain("__ntsc_test_finalize");
    expect(result.ir).toContain("test summary total=");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:test sem native:console falha com diagnóstico de compilação", () => {
  const { dir, entry } = createTempEntry(`
    import { describe, it, expect } from "native:test";

    describe("suite", () => {
      it("pass", () => {
        expect(1).toBe(1);
      });
    });
  `);
  try {
    const result = compile({ entry });
    expect(result.success).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("diagnóstico sintático de TypeScript falha compilação com mensagem objetiva", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    const x = ;
    console.log(x);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileAsmInProcess(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[compile] [ts] TS");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("entry inexistente falha com diagnóstico objetivo", () => {
  const output = join(
    mkdtempSync(join(tmpdir(), "ntsc-compiler-test-missing-entry-")),
    "out",
  );
  try {
    const missingEntry = join(
      resolve(ROOT),
      "fixtures",
      "missing",
      "index.ts",
    );
    const compileResult = compileWithCli(missingEntry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[compile] entry não encontrado no programa:");
    expect(compileResult.output).toContain("Compilation failed");
  } finally {
    rmSync(resolve(output, ".."), { recursive: true, force: true });
  }
});

test("TS Native Strong: uso explícito de any falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    const x: any = 1;
    console.log(x);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileAsmInProcess(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("any");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: index signature aberta falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    type OpenMap = { [key: string]: number };
    const m: OpenMap = { a: 1 };
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileAsmInProcess(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("index signature aberta");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: delete em campo obrigatório falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    type Obj = { x: number; y?: number };
    const obj: Obj = { x: 1, y: 2 };
    delete obj.x;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileAsmInProcess(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("delete só é permitido em campo opcional");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: delete em campo opcional é permitido", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    type Obj = { x?: number; y: number };
    const obj: Obj = { x: 1, y: 2 };

    describe("suite", () => {
      it("delete-optional", () => {
        delete obj.x;
        expect(obj.x).toBe(undefined);
        expect(obj.y).toBe(2);
        console.log("STRICT_DELETE_OPTIONAL_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileInProcess(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("STRICT_DELETE_OPTIONAL_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: acesso dinâmico por chave aberta falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    type Obj = { x: number; y: number };
    const obj: Obj = { x: 1, y: 2 };
    const k: string = "x";
    const v = obj[k];
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileInProcess(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("acesso dinâmico por chave");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: escrita em propriedade não declarada falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    type User = { id: number; name?: string };
    const u: User = { id: 1 };
    u.extra = 10;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileInProcess(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("escrita em propriedade não declarada");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: type assertion inseguro falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    const v = ("abc" as unknown as { x: number }).x;
    const out = v;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("type assertion");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: cast seguro por assignability compila", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    type Named = { name: string };
    type Person = { name: string; age: number };
    const p: Person = { name: "leo", age: 10 };
    const n = p as Named;

    describe("strict-cast", () => {
      it("cast seguro", () => {
        expect(n.name).toBe("leo");
        console.log("STRICT_SAFE_CAST_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("STRICT_SAFE_CAST_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: união literal com chave fora do layout falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    type Obj = { x: number; y: number };
    type Key = "x" | "z";
    function pick(flag: number): Key {
      if (flag > 0) return "x";
      return "z";
    }
    const obj: Obj = { x: 1, y: 2 };
    const key: Key = pick(1);
    const out = obj[key];
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("fora do layout tipado");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: obj[k] em união literal fechada não injeta helper dinâmico", () => {
  const { dir, entry } = createTempEntry(`
    type Obj = { x: number; y: number };
    type Key = "x" | "y";
    function pick(flag: number): Key {
      if (flag > 0) return "x";
      return "y";
    }
    const obj: Obj = { x: 1, y: 2 };
    let key: Key = pick(1);
    const a = obj[key];
    key = pick(0);
    obj[key] = a + 1;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    expect(asm).not.toContain("_ntsc_get_property");
    expect(asm).not.toContain("_ntsc_get_index");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: optional chain tipado não injeta helper dinâmico", () => {
  const { dir, entry } = createTempEntry(`
    type Obj = { x?: number; y: number };
    const obj: Obj = { y: 2 };
    const a = obj?.x;
    const b = obj.y;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    expect(asm).not.toContain("_ntsc_get_property");
    expect(asm).not.toContain("_ntsc_get_index");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("typed-layout: cadeia de member access como argumento de chamada sobrevive à captura por closure anterior", async () => {
  // Ver fixtures/checks/codegen/member_chain_call_argument_closure_capture.ts
  // e git show 771f624a:artifacts/pos-fix-20260905/compiler-fix.md para a causa provada
  // (colisão de profundidade AST/IR em resolve-typed-layout-pass.ts quando a
  // variável-base foi capturada por uma closure anterior na mesma função).
  const result = await compileAndRunFixtureCase({
    name: "member-chain-call-argument-closure-capture",
    entry: resolve(
      ROOT,
      checkFixture("member_chain_call_argument_closure_capture.ts"),
    ),
    done: "MEMBER_CHAIN_CALL_ARGUMENT_CLOSURE_CAPTURE OK",
    tempPrefix: "ntsc-member-chain-call-argument-closure-capture-",
  });
  expectFixtureRunCase(result);
});

test("typed-layout: optional member chain capturada preserva o offset real", async () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    interface Leaf { pad0: number; pad1: number; seq: number; }
    interface Node { leaf?: Leaf; }
    function runLater(fn: () => number): number { return fn(); }
    function combine(a: number, b: number): number { return a + b; }
    let failures = 0;
    const node: Node = { leaf: { pad0: 0, pad1: 0, seq: 6 } };
    const captured = runLater(() => node?.leaf?.seq ?? 0);
    const inline = combine(10, node?.leaf?.seq ?? 0);
    if (captured !== 6 || inline - captured !== 10) failures = failures + 1;
    console.log("TYPED_LAYOUT_OPTIONAL_CAPTURE failures=" + failures);
  `, "optional-captured-member-chain.ts");
  try {
    const output = join(dir, "out");
    const compileResult = await compileWithCliAsync(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = await runBinaryAsync(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("TYPED_LAYOUT_OPTIONAL_CAPTURE failures=0");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: eval e setPrototypeOf falham compilação", () => {
  const { dir, entry } = createTempEntry(`
    const a = eval("1 + 1");
    const obj = { x: 1 };
    Object.setPrototypeOf(obj, null);
    const done = a;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("eval");
    expect(compileResult.output).toContain("setPrototypeOf");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("identificador nao resolvido aponta o MODULO onde esta, nao a entrada", () => {
  // O emissor usava o arquivo de entrada com a linha/coluna do no real: o build
  // Android dizia `toggle-probe.tsx:19:16` para um erro em backend/telemetry.ts.
  const { dir, entry } = createTempProject(
    {
      "main.ts": 'import { console } from "native:console";\nimport { diagProbeRead } from "./modulo.ts";\nconsole.log("v=" + diagProbeRead());\n',
      "modulo.ts": "const base = 1;\nexport function diagProbeRead(): number { return base + performance.now(); }\n",
    },
    "main.ts",
  );
  try {
    const compileResult = compileWithCli(entry, join(dir, "out"));
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("TS2304: Cannot find name 'performance'.");
    expect(compileResult.output).toMatch(/Cannot find name 'performance'\. at \S*modulo\.ts:2:\d+/);
    expect(compileResult.output).not.toMatch(/Cannot find name 'performance'\. at \S*main\.ts/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("uso de performance sem import falha com diagnóstico de TypeScript", () => {
  const { dir, entry } = createTempEntry(`
    const start = performance.now();
    console.log(start);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("TS2304: Cannot find name 'performance'.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:performance com alias compila e executa", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { performance as perf } from "native:performance";
    const a = perf.now();
    const b = perf.now();
    console.log("PERF_ALIAS_DIFF", b - a);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("PERF_ALIAS_DIFF");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:performance now() é monotônico, sub-ms e alinhado com timeOrigin", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { performance } from "native:performance";
    let monotonic = true;
    let sawSubMs = false;
    let prev = performance.now();
    for (let i = 0; i < 256; i++) {
      const next = performance.now();
      const delta = next - prev;
      if (next < prev) monotonic = false;
      if (delta > 0 && delta < 1) sawSubMs = true;
      prev = next;
    }
    const timeOrigin = performance.timeOrigin;
    const approx = timeOrigin + performance.now();
    console.log("PERF_MONOTONIC", monotonic);
    console.log("PERF_SUBMS", sawSubMs);
    console.log("PERF_TIME_ORIGIN", timeOrigin);
    console.log("PERF_APPROX", approx);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const before = Date.now();
    const runResult = runBinary(output);
    const after = Date.now();
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("PERF_MONOTONIC true");
    expect(runResult.output).toContain("PERF_SUBMS true");
    const timeOriginMatch = runResult.output.match(/PERF_TIME_ORIGIN\s+([-0-9.]+)/);
    const approxMatch = runResult.output.match(/PERF_APPROX\s+([-0-9.]+)/);
    expect(timeOriginMatch).not.toBeNull();
    expect(approxMatch).not.toBeNull();
    const timeOrigin = Number(timeOriginMatch?.[1]);
    const approx = Number(approxMatch?.[1]);
    expect(Number.isFinite(timeOrigin)).toBe(true);
    expect(Number.isFinite(approx)).toBe(true);
    expect(timeOrigin).toBeGreaterThan(1_000_000_000_000);
    expect(approx).toBeGreaterThanOrEqual(before - 10_000);
    expect(approx).toBeLessThanOrEqual(after + 10_000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:performance mínimo com now() não injeta helpers de mark/measure/observer", () => {
  const { dir, entry } = createTempEntry(`
    import { performance } from "native:performance";
    const start = performance.now();
    const end = performance.now();
    const delta = end - start;
    const stable = delta >= 0 ? 1 : 0;
  `);
  const empty = createTempEntry("const a = 1;\nconst b = a + 1;\n");
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    expect(asm).not.toContain("__ntsc_perf_mark");
    expect(asm).not.toContain("__ntsc_perf_measure");
    expect(asm).not.toContain("__ntsc_perf_observe");
    expect(asm).not.toContain("__ntsc_perf_entry");
    expect(asm).not.toContain("ntsc_perf_time_origin_runtime");
    expect(asm).not.toContain("_ntsc_perf_origin_real_ns");
    expect(asm).toContain("clock_gettime_nsec_np");
    expect(asm).not.toContain("gettimeofday");
    // Quanto o relógio acrescenta a um programa vazio: o coletor, que todo programa leva, não entra na conta.
    const emptyOutput = join(empty.dir, "out");
    expect(compileWithCli(empty.entry, emptyOutput).status).toBe(0);
    const emptyAsm = readFileSync(`${emptyOutput}.s`, "utf8");
    expect(asm.split("\n").length - emptyAsm.split("\n").length).toBeLessThanOrEqual(300);
    expect(statSync(output).size - statSync(emptyOutput).size).toBeLessThanOrEqual(2048);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(empty.dir, { recursive: true, force: true });
  }
});

test("native:performance measure/getEntries funciona sob native:test", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";
    import { performance } from "native:performance";

    describe("native-performance-measure-native-test", () => {
      it("records a measure entry and exposes it through getEntries", () => {
        performance.mark("boot");
        performance.measure("boot-measure", "boot");
        const entries = performance.getEntries();
        const last = entries[entries.length - 1];
        console.log("PERF_MEASURE_NATIVE_TEST_COUNT", entries.length);
        console.log("PERF_MEASURE_NATIVE_TEST_LAST", last.entryType);
        console.log("PERF_MEASURE_NATIVE_TEST_DURATION", last.duration);
        expect(entries.length >= 2).toBe(true);
        expect(last.duration >= 0).toBe(true);
        console.log("PERF_MEASURE_NATIVE_TEST_DONE");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("PERF_MEASURE_NATIVE_TEST_COUNT");
    expect(runResult.output).toContain("PERF_MEASURE_NATIVE_TEST_LAST measure");
    expect(runResult.output).toContain("PERF_MEASURE_NATIVE_TEST_DONE");
    expect(runResult.output).toContain("test summary total=");
    expect(runResult.output).toMatch(/failed=\s*0/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fractional lane prints Infinity and NaN in console", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { performance } from "native:performance";
    const inf = performance.now() / 0;
    const nan = inf / inf;
    console.log("INF", inf);
    console.log("NAN", nan);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("INF Infinity");
    expect(runResult.output).toContain("NAN NaN");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fractional lane interpolates Infinity, NaN and decimal values", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { performance } from "native:performance";
    const inf = performance.now() / 0;
    const nan = inf / inf;
    const t = performance.timeOrigin / 3;
    console.log(\`INF=\${inf}\`);
    console.log(\`NAN=\${nan}\`);
    console.log(\`T=\${t}\`);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("INF=Infinity");
    expect(runResult.output).toContain("NAN=NaN");
    expect(runResult.output).toMatch(/T=[-0-9]+(?:\.[0-9]+|e[+-]?[0-9]+)/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("O2 integer path does not pull boxed Number helpers", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    function render(n: number): number {
      const next = n + 1;
      console.log(n);
      console.log(\`N=\${next}\`);
      return next;
    }
    render(41);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output, ["-O2"]);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("41");
    expect(runResult.output).toContain("N=42");
    const asm = readFileSync(`${output}.s`, "utf8");
    const mainIndex = asm.indexOf("\n_main:");
    const mainAsm = mainIndex >= 0 ? asm.slice(mainIndex) : asm;
    const helperIndex = mainAsm.indexOf("\n  .globl _ntsc_number_");
    const renderAsm =
      helperIndex >= 0 ? mainAsm.slice(0, helperIndex) : mainAsm;
    expect(renderAsm).toContain("bl _ntsc_number_to_string_runtime");
    expect(renderAsm).not.toContain("bl _ntsc_number_from_f64");
    expect(renderAsm).toContain("bl _ntsc_number_add_runtime");
    expect(renderAsm).not.toContain("bl _ntsc_number_sub_runtime");
    expect(renderAsm).not.toContain("bl _ntsc_number_mul_runtime");
    expect(renderAsm).not.toContain("bl _ntsc_number_div_runtime");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:map básico suporta set/get/has/delete/clear/size", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";
    import { Map } from "native:map";

    describe("native-map-basic", () => {
      it("set/get/has/delete/clear/size", () => {
        const m = new Map<number, number>();
        expect(m.size).toBe(0);
        m.set(10, 20);
        m.set(30, 40);
        expect(m.get(10)).toBe(20);
        expect(m.has(30)).toBe(true);
        expect(m.size).toBe(2);
        expect(m.delete(10)).toBe(true);
        expect(m.get(10)).toBe(undefined);
        expect(m.size).toBe(1);
        m.clear();
        expect(m.size).toBe(0);
        console.log("MAP_BASIC_DONE");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("MAP_BASIC_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:map suporta iterable canônico, forEach e for...of", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";
    import { Map } from "native:map";

    describe("native-map-iter", () => {
      it("iterable + forEach + forof", () => {
        const base = new Map<number, number>();
        base.set(1, 11);
        base.set(2, 22);
        const clone = new Map<number, number>(base.entries());
        let sumValues = 0;
        clone.forEach((value, _key, _map) => {
          sumValues = sumValues + value;
        });
        let sumEntries = 0;
        for (const [key, value] of clone) {
          sumEntries = sumEntries + key * 100 + value;
        }
        let sumKeys = 0;
        for (const key of clone.keys()) {
          sumKeys = sumKeys + key;
        }
        let sumVals2 = 0;
        for (const value of clone.values()) {
          sumVals2 = sumVals2 + value;
        }
        expect(sumValues).toBe(33);
        expect(sumEntries).toBe(333);
        expect(sumKeys).toBe(3);
        expect(sumVals2).toBe(33);
        console.log("MAP_ITER_DONE");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("MAP_ITER_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:map com alias compila e executa", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { Map as M } from "native:map";
    const m = new M<number, number>();
    m.set(7, 9);
    console.log("MAP_ALIAS", m.get(7));
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("MAP_ALIAS");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:set básico suporta add/has/delete/clear/size", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";
    import { Set } from "native:set";

    describe("native-set-basic", () => {
      it("add/has/delete/clear/size", () => {
        const s = new Set<number>();
        expect(s.size).toBe(0);
        s.add(10);
        s.add(20);
        s.add(20);
        expect(s.has(10)).toBe(true);
        expect(s.has(30)).toBe(false);
        expect(s.size).toBe(2);
        expect(s.delete(10)).toBe(true);
        expect(s.has(10)).toBe(false);
        expect(s.size).toBe(1);
        s.clear();
        expect(s.size).toBe(0);
        console.log("SET_BASIC_DONE");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("SET_BASIC_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:set suporta iterable canônico, forEach e for...of", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";
    import { Set } from "native:set";

    describe("native-set-iter", () => {
      it("iterable + forEach + forof", () => {
        const base = new Set<number>();
        base.add(1);
        base.add(2);
        const clone = new Set<number>(base.values());
        let forEachSum = 0;
        clone.forEach((value, key, _set) => {
          forEachSum = forEachSum + value + key;
        });
        let valuesSum = 0;
        for (const value of clone) {
          valuesSum = valuesSum + value;
        }
        let keysSum = 0;
        for (const key of clone.keys()) {
          keysSum = keysSum + key;
        }
        let valuesSum2 = 0;
        for (const value of clone.values()) {
          valuesSum2 = valuesSum2 + value;
        }
        let entriesSum = 0;
        for (const entry of clone.entries()) {
          entriesSum = entriesSum + entry[0] + entry[1];
        }
        expect(forEachSum).toBe(6);
        expect(valuesSum).toBe(3);
        expect(keysSum).toBe(3);
        expect(valuesSum2).toBe(3);
        expect(entriesSum).toBe(6);
        console.log("SET_ITER_DONE");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("SET_ITER_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:set com alias compila e executa", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { Set as S } from "native:set";
    const s = new S<number>();
    s.add(7);
    console.log("SET_ALIAS", s.has(7));
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("SET_ALIAS");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:string básico suporta length/charCodeAt/charAt/slice/substring", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";
    import "native:string";

    describe("native-string-basic", () => {
      it("basic methods", () => {
        expect("abc".length).toBe(3);
        expect("abc".charCodeAt(1)).toBe(98);
        const missing = "abc".charCodeAt(9);
        expect(missing !== missing).toBe(true);
        const middle = "abcdef".slice(1, 4);
        expect(middle.length).toBe(3);
        expect(middle.charCodeAt(0)).toBe(98);
        expect(middle.charCodeAt(2)).toBe(100);
        const tail = "abcdef".slice(-3);
        expect(tail.length).toBe(3);
        expect(tail.charCodeAt(0)).toBe(100);
        expect(tail.charCodeAt(2)).toBe(102);
        const swapped = "abcdef".substring(4, 1);
        expect(swapped.length).toBe(3);
        expect(swapped.charCodeAt(0)).toBe(98);
        expect(swapped.charCodeAt(2)).toBe(100);
        expect("abc".charAt(1).charCodeAt(0)).toBe(98);
        expect("abc".charAt(9).length).toBe(0);
        console.log("STRING_BASIC_DONE");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("STRING_BASIC_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:string suporta indexOf/lastIndexOf/startsWith/endsWith/includes", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";
    import {} from "native:string";

    describe("native-string-search", () => {
      it("search methods", () => {
        expect("banana".indexOf("na")).toBe(2);
        expect("banana".indexOf("na", 3)).toBe(4);
        expect("banana".lastIndexOf("na")).toBe(4);
        expect("banana".lastIndexOf("na", 3)).toBe(2);
        expect("banana".startsWith("ban")).toBe(true);
        expect("banana".startsWith("na", 2)).toBe(true);
        expect("banana".endsWith("ana")).toBe(true);
        expect("banana".endsWith("ban", 3)).toBe(true);
        expect("banana".includes("nan")).toBe(true);
        expect("banana".includes("nan", 3)).toBe(false);
        expect("banana".indexOf("")).toBe(0);
        expect("banana".lastIndexOf("")).toBe(6);
        expect("banana".includes("")).toBe(true);
        console.log("STRING_SEARCH_DONE");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("STRING_SEARCH_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json stringify básico suporta o subset V1", () => {
  const entry = resolve(ROOT, checkFixture("native_json_stringify_basic.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-json-stringify-basic-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("NATIVE_JSON_STRINGIFY_BASIC_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json stringify suporta replacer array", () => {
  const entry = resolve(ROOT, checkFixture("native_json_stringify_replacer_array.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-json-stringify-replacer-array-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("NATIVE_JSON_STRINGIFY_REPLACER_ARRAY_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json stringify suporta replacer função e pretty print", () => {
  const entry = resolve(ROOT, checkFixture("native_json_stringify_replacer_fn.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-json-stringify-replacer-fn-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("NATIVE_JSON_STRINGIFY_REPLACER_FN_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json stringify suporta clamp/truncate de space", () => {
  const entry = resolve(ROOT, checkFixture("native_json_stringify_space.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-json-stringify-space-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("NATIVE_JSON_STRINGIFY_SPACE_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:ts expõe intrínsecos canônicos com alias de import", () => {
  const entry = resolve(ROOT, checkFixture("native_ts_intrinsics_contract.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-ts-intrinsics-contract-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("NATIVE_TS_INTRINSICS_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json parse básico suporta o subset V1", () => {
  const entry = resolve(ROOT, checkFixture("native_json_parse_basic.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-json-parse-basic-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("NATIVE_JSON_PARSE_BASIC_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json parse suporta decimal/exponent no subset canônico", () => {
  const entry = resolve(ROOT, checkFixture("native_json_parse_numbers.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-json-parse-numbers-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("JSON_PARSE_NUM_0 1.25");
    expect(runResult.output).toContain("JSON_PARSE_NUM_1 -0.5");
    expect(runResult.output).toContain("JSON_PARSE_NUM_2 602");
    expect(runResult.output).toContain("JSON_PARSE_NUM_3 -0.3");
    expect(runResult.output).toContain("JSON_PARSE_OBJ_RATIO 1.25");
    expect(runResult.output).toContain("JSON_PARSE_OBJ_SCORE -2500");
    expect(runResult.output).toContain("NATIVE_JSON_PARSE_NUMBERS_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json parse suporta escapes no subset canônico", () => {
  const entry = resolve(ROOT, checkFixture("native_json_parse_escapes.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-json-parse-escapes-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("NATIVE_JSON_PARSE_ESCAPES_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json parse suporta reviver no caminho dinâmico", () => {
  const entry = resolve(ROOT, checkFixture("native_json_parse_reviver_basic.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-json-parse-reviver-basic-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("NATIVE_JSON_PARSE_REVIVER_BASIC_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json roundtrip básico compila e executa", () => {
  const entry = resolve(ROOT, checkFixture("native_json_roundtrip_basic.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-json-roundtrip-basic-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("NATIVE_JSON_ROUNDTRIP_BASIC_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json unicode BMP permanece estável em parse/stringify", () => {
  const entry = resolve(ROOT, checkFixture("native_json_unicode_roundtrip.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-json-unicode-roundtrip-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("NATIVE_JSON_UNICODE_ROUNDTRIP_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json parse tipado não usa helper dinâmico no main", () => {
  const { dir, entry } = createTempEntry(`
    import { JSON } from "native:json";
    const parsed = JSON.parse<{ id: number; profile: { age: number } }>("{\\"id\\":7,\\"profile\\":{\\"age\\":33}}");
    const out = parsed.id + parsed.profile.age;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    const mainStart = asm.indexOf(".globl _main");
    expect(mainStart).toBeGreaterThanOrEqual(0);
    const nextGlobal = asm.indexOf(".globl ", mainStart + 1);
    const mainAsm =
      nextGlobal >= 0 ? asm.slice(mainStart, nextGlobal) : asm.slice(mainStart);
    expect(asm).toContain("__ntsc_json_parse_typed_native");
    expect(asm).not.toContain("__ntsc_json_typed_parse_value_");
    expect(mainAsm).not.toContain("__ntsc_json_get_property_api");
    expect(mainAsm).not.toContain("__ntsc_json_get_index_api");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:jni decorators sintetizam ABI Java_* equivalente ao path explícito no direct hello", () => {
  const { dir: decoratorDir, entry: decoratorEntry } = createTempAndroidJniHelloEntry();
  const { dir, entry: explicitEntry } = createTempEntry(`
    import { type JInt } from "native:jni";
    export function Java_dev_nativets_directhello_MainActivity_nativeJniVersion(
      _env: unknown,
      _thiz: unknown,
    ): JInt {
      return 1 as JInt;
    }

    export function Java_dev_nativets_directhello_MainActivity_nativeMessage(
      _env: unknown,
      _thiz: unknown,
    ): string {
      return "Olá mundo";
    }

    export function Java_dev_nativets_directhello_MainActivity_nativeEcho(
      _env: unknown,
      _thiz: unknown,
      message: string,
    ): string {
      return message;
    }
  `);
  try {
    const decoratorOutput = join(decoratorDir, "decorator");
    const explicitOutput = join(dir, "explicit");
    const decoratorCompile = compileWithCli(decoratorEntry, decoratorOutput, [
      "--artifact=shared",
      "--platform=android",
    ]);
    const explicitCompile = compileWithCli(explicitEntry, explicitOutput, [
      "--artifact=shared",
      "--platform=android",
    ]);
    expect(decoratorCompile.status).toBe(0);
    expect(explicitCompile.status).toBe(0);
    const decoratorAsm = readFileSync(`${decoratorOutput}.s`, "utf8");
    const explicitAsm = readFileSync(`${explicitOutput}.s`, "utf8");

    for (const symbol of [
      "Java_dev_nativets_directhello_MainActivity_nativeJniVersion",
      "Java_dev_nativets_directhello_MainActivity_nativeMessage",
      "Java_dev_nativets_directhello_MainActivity_nativeEcho",
    ]) {
      expect(decoratorAsm).toContain(`${symbol}:`);
      expect(explicitAsm).toContain(`${symbol}:`);
    }
    expect(decoratorAsm).toContain("Java_dev_nativets_directhello_MainActivity_nativeMessage:");
    expect(explicitAsm).toContain("Java_dev_nativets_directhello_MainActivity_nativeMessage:");
    expect(decoratorAsm).toContain("Java_dev_nativets_directhello_MainActivity_nativeEcho:");
    expect(explicitAsm).toContain("Java_dev_nativets_directhello_MainActivity_nativeEcho:");
    expect(decoratorAsm).toContain("Java_dev_nativets_directhello_MainActivity_nativeJniVersion:");
    expect(explicitAsm).toContain("Java_dev_nativets_directhello_MainActivity_nativeJniVersion:");
  } finally {
    rmSync(decoratorDir, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:jni decorator fixture básico sintetiza Java_* sem runtime __decorate", () => {
  const entry = resolve(
    ROOT,
    checkFixture("native_jni_decorator_basic.ts"),
  );
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-jni-decorator-basic-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output, [
      "--artifact=shared",
      "--platform=android",
    ]);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    expect(asm).toContain("Java_com_example_Greeter_greet:");
    expect(asm).toContain("Java_com_example_Greeter_add:");
    expect(asm).toContain("Java_com_example_Greeter_ping:");
    expect(asm).toContain("Java_com_example_Math_multiply:");
    expect(asm).not.toContain("__decorate");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("android shared converte string raw JNI com GetStringUTFChars/ReleaseStringUTFChars/NewStringUTF", () => {
  const { dir, entry } = createTempAndroidJniHelloEntry();
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output, [
      "--artifact=shared",
      "--platform=android",
    ]);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    const echoBlock = asm.match(
      /Java_dev_nativets_directhello_MainActivity_nativeEcho:[\s\S]*?\.L_fn_body_[0-9]+:/,
    )?.[0];
    const messageBlock = asm.match(
      /Java_dev_nativets_directhello_MainActivity_nativeMessage:[\s\S]*?\.L_fn_body_[0-9]+:/,
    )?.[0];
    expect(echoBlock).toBeTruthy();
    expect(messageBlock).toBeTruthy();
    expect(echoBlock).toContain("#1352");
    expect(echoBlock).toContain("#1360");
    expect(echoBlock).toContain(".L_jni_string_ret_call_");
    expect(echoBlock).not.toContain(".L_jni_raw_ret_inspect_");
    expect(messageBlock).toContain("#1336");
    expect(messageBlock).toContain(".L_jni_string_ret_call_");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("android shared emite wrapper JNI raw para export `Java_*`", () => {
  const { dir, entry } = createTempAndroidJniHelloEntry();
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output, [
      "--artifact=shared",
      "--platform=android",
    ]);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    const wrapper = asm.match(
      /Java_dev_nativets_directhello_MainActivity_nativeMessage:[\s\S]*?\.L_fn_body_[0-9]+:/,
    )?.[0];
    expect(wrapper).toBeTruthy();
    expect(wrapper).toMatch(/stp x29, x30, \[sp, #-[0-9]+\]!/);
    expect(wrapper).toMatch(/stur x0, \[x29, #-[0-9]+\]/);
    expect(wrapper).toMatch(/stur x1, \[x29, #-[0-9]+\]/);
    expect(wrapper).toContain("bl malloc");
    expect(wrapper).toContain("movz x0, #10");
    expect(wrapper).toContain("bl .L_fn_body_");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("android shared prioriza retorno `jstring` no ABI JNI mesmo se o kind intermediário vier como `opaque`", () => {
  const asm = emitProgram(
    [
      {
        kind: "function",
        name: "Java_dev_nativets_directhello_MainActivity_nativeEcho",
        params: ["message"],
        paramTypes: ["string"],
        rawAbi: "jni",
        rawJniParamAbiKinds: ["jopaque", "jopaque", "jstring"],
        rawJniReturnKind: "opaque",
        rawJniReturnAbiKind: "jstring",
        body: [
          {
            kind: "return",
            value: { kind: "Identifier", name: "message" },
          },
        ],
      },
    ],
    {
      artifactMode: "shared",
      platform: "android",
      arch: "arm64",
    },
  );
  const wrapper = asm.match(
    /Java_dev_nativets_directhello_MainActivity_nativeEcho:[\s\S]*?\.L_fn_body_[0-9]+:/,
  )?.[0];
  expect(wrapper).toBeTruthy();
  expect(wrapper).toContain(".L_jni_raw_ret_string_");
  expect(wrapper).not.toContain(".L_jni_raw_ret_inspect_");
});

test("android shared normaliza retorno `jint` de `Java_*` como inteiro raw, não handle opaco", () => {
  const { dir, entry } = createTempAndroidJniHelloEntry();
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output, [
      "--artifact=shared",
      "--platform=android",
    ]);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    const wrapper = asm.match(
      /Java_dev_nativets_directhello_MainActivity_nativeJniVersion:[\s\S]*?\.L_fn_body_[0-9]+:/,
    )?.[0];
    expect(wrapper).toBeTruthy();
    expect(wrapper).toMatch(/bl ntsc_value_to_i32_runtime/);
    expect(wrapper).not.toMatch(/\.L_jni_raw_ret_inspect_[^:]*:/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("android shared usa fast-path estático de utf8 para literais e preserva copy path dinâmico para JNI", () => {
  const { dir, entry } = createTempAndroidJniHelloEntry();
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output, [
      "--artifact=shared",
      "--platform=android",
    ]);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    expect(asm).toContain('.asciz "Olá mundo"');
    expect(asm).toContain("Java_dev_nativets_directhello_MainActivity_nativeMessage");
    expect(asm).toContain("Java_dev_nativets_directhello_MainActivity_nativeEcho");
    expect(asm).toMatch(
      /Java_dev_nativets_directhello_MainActivity_nativeMessage:[\s\S]*?\.L_jni_string_ret_static_[^:]*:\n\s+ldr x\d+, \[x\d+, #40\]/,
    );
    expect(asm).toMatch(
      /Java_dev_nativets_directhello_MainActivity_nativeEcho:[\s\S]*?\.L_jni_string_ret_copy_[^:]*:[\s\S]*?bl memcpy/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("assembly data string literals escape assembler-sensitive bytes", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    console.log("ASM_ESCAPE_CANARY", "quote:\\" slash:\\\\ newline:\\n tab:\\t cr:\\r nul:\\0 esc:\\x1b del:\\x7f utf8:Olá");
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    expect(compileResult.output).not.toContain("unterminated string");
    const asm = readFileSync(`${output}.s`, "utf8");
    expect(asm).toContain("ASM_ESCAPE_CANARY");
    expect(asm).toContain("utf8:Olá");
    expect(asm).toContain('\\"');
    expect(asm).toContain("\\\\");
    expect(asm).toContain("\\n");
    expect(asm).toContain("\\t");
    expect(asm).toContain("\\r");
    expect(asm).toContain("\\000");
    expect(asm).toContain("\\033");
    expect(asm).toContain("\\177");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("android shared preserva a base de ForeignHandle no unwrap de ponteiros JNI", () => {
  const { dir, entry } = createTempAndroidJniHelloEntry();
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output, [
      "--artifact=shared",
      "--platform=android",
    ]);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    expect(asm).toContain("__ntsc_ffi_GetVersion:");
    expect(asm).toContain("Java_dev_nativets_directhello_MainActivity_nativeMessage");
    expect(asm).not.toMatch(
      /__ntsc_ffi_GetVersion:[\s\S]*?cset (x\d+), eq\n\s+cbnz \1, \.L_ffi_ptr_unwrap_[^\n]+\n\s+ldr x\d+, \[\1, #32\]/,
    );
    expect(asm).not.toMatch(
      /Java_dev_nativets_directhello_MainActivity_nativeMessage:[\s\S]*?cset (x\d+), eq\n\s+cbnz \1, \.L_jni_raw_ret_unwrap_[^\n]+\n\s+ldr x0, \[\1, #32\]/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("android shared normaliza retorno numérico raw JNI para aliases `jint = number`", () => {
  const { dir, entry } = createTempAndroidJniHelloEntry();
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output, [
      "--artifact=shared",
      "--platform=android",
    ]);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    const nativeJniVersionBlock = asm.match(
      /Java_dev_nativets_directhello_MainActivity_nativeJniVersion:[\s\S]*?\.L_fn_body_[0-9]+:/,
    )?.[0];
    expect(nativeJniVersionBlock).toBeTruthy();
    expect(nativeJniVersionBlock).toContain("bl ntsc_value_to_i32_runtime");
    expect(nativeJniVersionBlock).not.toContain(".L_jni_raw_ret_unwrap_");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("android shared sign-extends signed `jint` params before boxing as TS numbers", () => {
  const asm = emitProgram(
    [
      {
        kind: "function",
        name: "Java_dev_nativets_directhello_MainActivity_nativeSignedDelta",
        params: ["delta"],
        paramTypes: ["number"],
        rawAbi: "jni",
        rawJniParamAbiKinds: ["jopaque", "jopaque", "jint"],
        rawJniReturnKind: "number",
        rawJniReturnAbiKind: "jint",
        body: [
          {
            kind: "return",
            value: { kind: "Identifier", name: "delta" },
          },
        ],
      },
    ],
    {
      artifactMode: "shared",
      platform: "android",
      arch: "arm64",
    },
  );
  const wrapper = asm.match(
    /Java_dev_nativets_directhello_MainActivity_nativeSignedDelta:[\s\S]*?\.L_fn_body_[0-9]+:/,
  )?.[0];
  expect(wrapper).toBeTruthy();
  expect(wrapper).toMatch(/sxtw x\d+, w\d+/);
  expect(wrapper).toMatch(/sxtw x\d+, w\d+[\s\S]*?lsl x\d+, x\d+, #3/);
});

test("android shared mantém entradas JNI raw e faz unwrap de handle opaco no retorno", () => {
  const { dir, entry } = createTempAndroidJniHelloEntry();
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output, [
      "--artifact=shared",
      "--platform=android",
    ]);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    expect(asm).not.toContain(".L_jni_raw_arg_done_");
    expect(asm).not.toContain(".L_jni_raw_arg_null_");
    expect(asm).toContain(".L_ffi_ptr_unwrap_");
    expect(asm).toMatch(/str x\d+, \[x\d+, #32\]/);
    expect(asm).toMatch(/ldr x\d+, \[x\d+, #32\]/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Java_* raw JNI export não pode ser chamado de ts-native", () => {
  const { dir, entry } = createTempEntry(`
    import { jni } from "native:jni";

    @jni.class("dev.nativets.directhello.MainActivity")
    export class MainActivityBindings {
      @jni.method()
      static nativeMessage(): string {
        return "Olá mundo";
      }
    }

    export function main(): string {
      return MainActivityBindings.nativeMessage();
    }
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output, [
      "--artifact=shared",
      "--platform=android",
    ]);
    expect(compileResult.status).not.toBe(0);
    const diagnostic = stripAnsi(compileResult.output);
    expect(diagnostic).toMatch(
      /Class 'MainActivityBindings' \(with JNI exports\) cannot be called from ts-native|Unresolved identifier: MainActivityBindings/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("android arm64 number-to-string usa assinatura ELF de snprintf", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    const value: number = 1 / 2;
    console.log(\`n=\${value}\`);
  `);
  try {
    const output = join(dir, "libnumber_to_string");
    const compileResult = compileWithCli(entry, output, ["--artifact=shared", "--platform=android"]);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    const helper = asm.match(/ntsc_number_to_string_runtime:[\s\S]*?L_ntsc_number_to_string_nan:/)?.[0] ?? "";
    expect(helper).toContain("adrp x2, L_ntsc_number_fmt");
    expect(helper).toContain("add x2, x2, :lo12:L_ntsc_number_fmt");
    expect(helper).toContain("bl snprintf");
    expect(helper).not.toContain("mov w2, #0");
    expect(helper).not.toContain("mov x3, #-1");
    expect(helper).not.toContain("___snprintf_chk");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("tsx: projeto temporário fora do repo ainda resolve pacotes workspace via imports explícitos", () => {
  const { dir, entry } = createTempProject(
    {
      "entry.tsx": `
import { console } from "native:console";
import { jsx, jsxs, Fragment } from "@meedwire/ts-native-ui/jsx-runtime";
import { isElement } from "@meedwire/ts-native-ui";

const tree = <div />;
if (!isElement(tree)) throw new Error("expected element");
if (isElement(tree)) console.log("TSX_WORKSPACE_RESOLVE_NAME", tree.tagName);
console.log("TSX_WORKSPACE_RESOLVE_DONE");
      `,
    },
    "entry.tsx",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("TSX_WORKSPACE_RESOLVE_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("tsx: arquivo .tsx sem imports de runtime JSX falha cedo", () => {
  const entry = resolve(
    ROOT,
    checkFixture("ts_native_ui_negative_missing_jsx_import_source.tsx"),
  );
  const dir = mkdtempSync(join(tmpdir(), "ntsc-tsx-missing-jsx-import-source-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("jsx");
    expect(compileResult.output).toContain("Fragment");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("tsx: spread attr falha cedo no subset TSX atual", () => {
  const entry = resolve(
    ROOT,
    checkFixture("ts_native_ui_negative_spread_attr.tsx"),
  );
  const dir = mkdtempSync(join(tmpdir(), "ntsc-tsx-spread-attr-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("spread");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ts-native-ui: core permanece agnóstico e registry/manifest continuam sem UI", () => {
  const coreFiles = [
    "packages/ts-native-compiler/src/index.ts",
    "packages/ts-native-compiler/src/parser/lower.ts",
    "packages/ts-native-compiler/src/runtime/module-p1.ts",
    "packages/ts-native-compiler/src/strict/native-strong.ts",
    "packages/ts-native-compiler/src/pipeline/tsx.ts",
    "packages/ts-native-compiler/src/pipeline/workspace-modules.ts",
  ];
  for (const rel of coreFiles) {
    const content = readFileSync(resolve(ROOT, rel), "utf8");
    expect(content).not.toContain("ts-native-ui");
    expect(content).not.toContain("ts-native-ui-engine");
    expect(content).not.toContain("ts-native-ui-css");
    expect(content).not.toContain("native:ui");
  }

  const registryContent = readFileSync(
    resolve(ROOT, "packages/ts-native-compiler/src/features/registry.ts"),
    "utf8",
  );
  const manifestContent = readFileSync(
    resolve(ROOT, "packages/ts-native-compiler/src/runtime/manifest.ts"),
    "utf8",
  );
  expect(registryContent).not.toContain("ts-native-ui");
  expect(registryContent).not.toContain("ts-native-ui-engine");
  expect(registryContent).not.toContain("ts-native-ui-css");
  expect(registryContent).not.toContain("native:ui");
  expect(manifestContent).not.toContain("ts-native-ui");
  expect(manifestContent).not.toContain("ts-native-ui-engine");
  expect(manifestContent).not.toContain("ts-native-ui-css");
  expect(manifestContent).not.toContain("native:ui");
});

test("native:json parse rejeita números inválidos em runtime", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { JSON } from "native:json";
    const out = JSON.parse<number>("1.");
    console.log(out);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).not.toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json parse tipado rejeita campo obrigatório ausente em runtime", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { JSON } from "native:json";
    const out = JSON.parse<{ id: number; profile: { age: number } }>("{\\"id\\":7}");
    console.log(out.profile.age);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).not.toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json parse tipado rejeita campo extra em runtime", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { JSON } from "native:json";
    const out = JSON.parse<{ id: number }>("{\\"id\\":7,\\"extra\\":1}");
    console.log(out.id);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).not.toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json parse tipado rejeita tipo incompatível estrutural em runtime", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { JSON } from "native:json";
    const out = JSON.parse<{ profile: { age: number } }>("{\\"profile\\":[1,2,3]}");
    console.log(out.profile.age);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).not.toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json parse rejeita unicode escape inválido em runtime", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { JSON } from "native:json";
    const out = JSON.parse<string>("\\"\\\\u00ZZ\\"");
    console.log(out);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).not.toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:date suporta now/getTime/valueOf", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";
    import { Date } from "native:date";

    describe("native-date-v1", () => {
      it("now/getTime/valueOf", () => {
        const now = Date.now();
        const d = new Date(now);
        expect(now > 0).toBe(true);
        expect(d.getTime()).toBe(now);
        expect(d.valueOf()).toBe(now);
        console.log("DATE_V1_DONE");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("DATE_V1_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:date com alias compila e executa", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { Date as D } from "native:date";
    const now = D.now();
    const d = new D(now);
    console.log("DATE_ALIAS", d.getTime());
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("DATE_ALIAS");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: uso de Date sem import de native:date falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    const d = new Date();
    const now = Date.now();
    const out = now + (d ? 1 : 0);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("native:date");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:map caminho canônico não injeta lookup dinâmico", () => {
  const { dir, entry } = createTempEntry(`
    import { Map } from "native:map";
    const m = new Map<number, number>();
    m.set(1, 2);
    const v = m.get(1);
    const h = m.has(1);
    const s = m.size;
    const done = (v ?? 0) + (h ? 1 : 0) + s;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    const mainStart = asm.indexOf(".globl _main");
    expect(mainStart).toBeGreaterThanOrEqual(0);
    const nextGlobal = asm.indexOf(".globl ", mainStart + 1);
    const mainAsm =
      nextGlobal >= 0 ? asm.slice(mainStart, nextGlobal) : asm.slice(mainStart);
    expect(mainAsm).not.toContain("_ntsc_get_property");
    expect(mainAsm).not.toContain("_ntsc_get_index");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:set caminho canônico não injeta lookup dinâmico", () => {
  const { dir, entry } = createTempEntry(`
    import { Set } from "native:set";
    const s = new Set<number>();
    s.add(1);
    const h = s.has(1);
    const d = s.delete(2);
    const z = s.size;
    const done = (h ? 1 : 0) + (d ? 1 : 0) + z;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    const mainStart = asm.indexOf(".globl _main");
    expect(mainStart).toBeGreaterThanOrEqual(0);
    const nextGlobal = asm.indexOf(".globl ", mainStart + 1);
    const mainAsm =
      nextGlobal >= 0 ? asm.slice(mainStart, nextGlobal) : asm.slice(mainStart);
    expect(mainAsm).not.toContain("_ntsc_get_property");
    expect(mainAsm).not.toContain("_ntsc_get_index");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:string caminho canônico não injeta lookup dinâmico", () => {
  const { dir, entry } = createTempEntry(`
    import "native:string";
    const text = "bananas";
    const len = text.length;
    const part = text.slice(1, 4);
    const idx = text.indexOf("na");
    const match = text.startsWith("ba");
    const done = len + part.length + idx + (match ? 1 : 0);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    const mainStart = asm.indexOf(".globl _main");
    expect(mainStart).toBeGreaterThanOrEqual(0);
    const nextGlobal = asm.indexOf(".globl ", mainStart + 1);
    const mainAsm =
      nextGlobal >= 0 ? asm.slice(mainStart, nextGlobal) : asm.slice(mainStart);
    expect(mainAsm).not.toContain("_ntsc_get_property");
    expect(mainAsm).not.toContain("_ntsc_get_index");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:json stringify tipado não injeta lookup dinâmico", () => {
  const entry = resolve(ROOT, checkFixture("native_json_stringify_typed_layout.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-json-typed-layout-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    const mainStart = asm.indexOf(".globl _main");
    expect(mainStart).toBeGreaterThanOrEqual(0);
    const nextGlobal = asm.indexOf(".globl ", mainStart + 1);
    const mainAsm =
      nextGlobal >= 0 ? asm.slice(mainStart, nextGlobal) : asm.slice(mainStart);
    expect(mainAsm).not.toContain("_ntsc_get_property");
    expect(mainAsm).not.toContain("_ntsc_get_index");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: new Map sem type args falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    import { Map } from "native:map";
    const m = new Map();
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("new Map exige type arguments");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: new Set sem type args falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    import { Set } from "native:set";
    const s = new Set();
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("new Set exige type arguments");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: Map<any, V> e Map<K, unknown> falham compilação", () => {
  const { dir, entry } = createTempEntry(`
    import { Map } from "native:map";
    const a: Map<any, number> = new Map<number, number>();
    const b: Map<number, unknown> = new Map<number, number>();
    const out = a.size + b.size;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("não permite K = any/unknown");
    expect(compileResult.output).toContain("não permite V = any/unknown");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: Set<any> e Set<unknown> falham compilação", () => {
  const { dir, entry } = createTempEntry(`
    import { Set } from "native:set";
    const a: Set<any> = new Set<number>();
    const b: Set<unknown> = new Set<number>();
    const out = a.size + b.size;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("não permite T = any/unknown");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: uso de Map sem import de native:map falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    const m: Map<number, number> = new Map<number, number>();
    const out = m.size;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("native:map");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: uso de Set sem import de native:set falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    const s: Set<number> = new Set<number>();
    const out = s.size;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("native:set");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: uso de string sem import de native:string falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    const part = "banana".slice(1, 3);
    const len = part.length;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("native:string");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: native:string bloqueia métodos fora do subset", () => {
  const { dir, entry } = createTempEntry(`
    import "native:string";
    const out = "banana".localeCompare("b");
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("native:string ainda não suporta");
    expect(compileResult.output).toContain("localeCompare");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: uso de JSON sem import de native:json falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    const out = JSON.stringify({ id: 1 });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("native:json");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: native:json continua bloqueando valores fora do subset no overload estendido", () => {
  const entry = resolve(ROOT, checkFixture("native_json_negative_unsupported.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-json-negative-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("JSON.stringify");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: native:json bloqueia JSON.parse<T>(text, reviver)", () => {
  const entry = resolve(
    ROOT,
    checkFixture("native_json_negative_reviver_typed.ts"),
  );
  const dir = mkdtempSync(join(tmpdir(), "ntsc-native-json-negative-reviver-typed-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("JSON.parse<T>");
    expect(compileResult.output).toContain("reviver");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: native:json bloqueia tipos fora do subset", () => {
  const { dir, entry } = createTempEntry(`
    import { JSON } from "native:json";
    import { Set } from "native:set";
    const value = new Set<number>();
    const out = JSON.stringify(value);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("JSON.stringify");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: native:json bloqueia generic incompatível em JSON.parse<T>", () => {
  const { dir, entry } = createTempEntry(`
    import { JSON } from "native:json";
    import { Set } from "native:set";
    const parsed = JSON.parse<{ bad: Set<number> }>("{\\"bad\\":[]}");
    const out = parsed;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("[strict]");
    expect(compileResult.output).toContain("JSON.parse<T>");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("O2 aplica scalar replacement conservadora para objeto local simples", () => {
  const { dir, entry } = createTempEntry(`
    function sumLocalObject(): number {
      const point = { x: 20, y: 22 };
      return point.x + point.y;
    }
    const result = sumLocalObject();
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output, ["-O2"]);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    expect(countProgramMallocCalls(asm)).toBeLessThanOrEqual(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("template literal em console compila e executa com interpolação", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    const value = 42;
    const ok = true;
    console.log(\`TPL value=\${value} ok=\${ok}\`);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("TPL value=42 ok=true");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("shape local estável preserva semântica em O2", () => {
  const entry = resolve(ROOT, checkFixture("shape_object_access.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-shape-object-access-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output, ["-O2"]);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(stripAnsi(runResult.output)).toContain("SHAPE_OBJECT_ACCESS 40");
    const asm = readFileSync(`${output}.s`, "utf8");
    expect(countProgramMallocCalls(asm)).toBeLessThanOrEqual(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("tagged template básico compila e executa sem crash", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";

    function tag(strings: TemplateStringsArray, value: number): number {
      const _raw = strings.raw[0];
      console.log(strings[0]);
      console.log("TAG_RAW_ACCESS");
      return value + 1;
    }

    const out = tag\`hello-\${41}\`;
    console.log("TAG_OUT", out);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("TAG_RAW_ACCESS");
    expect(runResult.output).toContain("TAG_OUT");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runtime core canônico preserva object literal e member access", () => {
  const entry = resolve(ROOT, checkFixture("runtime_core_object_literal.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-runtime-core-object-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    const stdout = stripAnsi(runResult.output);
    expect(stdout).toContain("RUNTIME_CORE_OBJECT_LITERAL 20 22");
    expect(stdout).toContain("RUNTIME_CORE_OBJECT_LITERAL_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runtime core canônico preserva closure indireta com _env", () => {
  const entry = resolve(ROOT, checkFixture("runtime_core_closure_call.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-runtime-core-closure-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    expect(asm).toContain("_ntsc_trap_not_function");
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(stripAnsi(runResult.output)).toContain("RUNTIME_CORE_CLOSURE_CALL_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runtime core canônico preserva Error.message local e em catch", () => {
  const entry = resolve(ROOT, checkFixture("runtime_core_error_message.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-runtime-core-error-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    expect(asm).toMatch(/\.L_ntsc_shape_[a-f0-9]+_message/);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    const stdout = stripAnsi(runResult.output);
    expect(stdout).toContain("RUNTIME_CORE_ERROR_MESSAGE_LOCAL boom");
    expect(stdout).toContain("RUNTIME_CORE_ERROR_MESSAGE_CATCH boom");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runtime core exception boundary protege try/finally sem outer catch", () => {
  const entry = resolve(ROOT, checkFixture("runtime_core_try_finally_invalid_jmp_guard.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-runtime-core-try-finally-jmp-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const asm = readFileSync(`${output}.s`, "utf8");
    expect(asm).toContain("ntsc_trap_uncaught_exception");
    // O registro de ativacao do try (jmp_buf/old/ret) vive no FRAME dentro de
    // funcao (reentrancia sob recursao); o contrato observavel no asm e o
    // save/restore do handler corrente global.
    expect(asm).toContain("_ntsc_current_jmp_buf");
    const runResult = runBinary(output);
    expect(runResult.status).not.toBe(0);
    const stdout = stripAnsi(runResult.output);
    expect(stdout).toContain("RUNTIME_CORE_TRY_FINALLY_MARKER 1");
    expect(stdout).toContain("[runtime] uncaught exception");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runtime core canônico preserva optional chain sobre objeto e nullish", () => {
  const entry = resolve(ROOT, checkFixture("runtime_core_optional_chain.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-runtime-core-optional-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    const stdout = stripAnsi(runResult.output);
    expect(stdout).toContain("RUNTIME_CORE_OPTIONAL_CHAIN_NULLISH undefined");
    expect(stdout).toContain("RUNTIME_CORE_OPTIONAL_CHAIN_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("programa sem heap core dinâmico não injeta helpers canônicos de heap", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    const value = 42;
    console.log("NO_HEAP_CORE", value);
  `);
  try {
    const result = compile({ entry });
    expect(result.success).toBe(true);
    expect(result.ir).not.toContain("_ntsc_get_property");
    expect(result.ir).not.toContain("_ntsc_get_index");
    expect(result.ir).not.toContain("_ntsc_trap_not_function");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("switch com discriminante constante evita dispatch dinâmico no assembly", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    describe("switch-const", () => {
      it("constant", () => {
        let hit = 0;
        switch (2) {
          case 2:
            hit = 2;
            break;
          default:
            hit = 9;
            break;
        }
        expect(hit).toBe(2);
        console.log("SWITCH_CONST_OPT_OK");
      });
    });
  `);
  try {
    const result = compile({ entry });
    expect(result.success).toBe(true);
    expect(result.ir).not.toContain(".L_switch_clause_");
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("SWITCH_CONST_OPT_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("switch com parâmetro number executa casos e default sem estreitamento literal", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    function select(value: number): number {
      switch (value) {
        case 2: return 20;
        case 3: return 30;
        default: return 90;
      }
    }

    describe("switch-runtime", () => {
      it("number parameter", () => {
        expect(select(2)).toBe(20);
        expect(select(3)).toBe(30);
        expect(select(4)).toBe(90);
        console.log("SWITCH_RUNTIME_NUMBER_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compiled = compileWithCli(entry, output);
    expect(compiled.status, compiled.output).toBe(0);
    const run = runBinary(output);
    expect(run.status, run.output).toBe(0);
    expect(run.output).toContain("SWITCH_RUNTIME_NUMBER_OK");
    expect(run.output).toMatch(/failed=\s*0/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("O2 aplica fast-path de counted for e elimina loop genérico", () => {
  const { dir, entry } = createTempEntry(`
    const LIMIT = 1000;
    for (let i = 0; i < LIMIT; i++) {
    }
  `);
  try {
    const result = compile({ entry, optLevel: "O2" });
    expect(result.success).toBe(true);
    expect(result.ir).toContain(".L_opt_for_loop_");
    expect(result.ir).not.toContain(".L_for_body_");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("O2 não colide ids de região TypedMIR em literais JSX sintetizados sem loc", () => {
  // Regressão: o lowering JSX sintetiza arrays/objetos de children SEM `loc`,
  // então todos caíam no mesmo id `array:unknown:0:0`/`object:unknown:0:0`.
  // Sob O1/O2, verifyTypedMirProgram os tratava como duplicados e abortava com
  // "TypedMIR region duplicated: object:unknown:0:0", quebrando a compilação de
  // QUALQUER app ts-native-ui otimizado. buildTypedMirProgram agora uniquifica
  // o id quando o nó não tem loc (essas regiões têm loc:null e nunca são
  // casadas por getTypedRegion, então o sufixo é inócuo ao resto do pipeline).
  const { dir, entry } = createTempProject(
    {
      "ui.tsx": `
import { jsx, jsxs, Fragment } from "@meedwire/ts-native-ui/jsx-runtime";
import "./app.css";

export default function App() {
  return (
    <div id="root">
      <section id="a"><span>um</span><span>dois</span></section>
      <section id="b"><span>tres</span><span>quatro</span></section>
    </div>
  );
}
      `,
      "app.css": `#root { color: white; }`,
    },
    "ui.tsx",
  );
  try {
    const output = join(dir, "libntui_web_app");
    const compileResult = compileWithCli(
      entry,
      output,
      ["--artifact=shared", "--platform=darwin", "-O2"],
      { link: false },
    );
    expect(stripAnsi(compileResult.output)).not.toContain("TypedMIR region duplicated");
    expect(compileResult.status).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("O2 preserva resultado de loop com estado mutável (paridade com O0)", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";

    const LIMIT = 5000;
    let state = 1;
    let acc = 0;

    for (let i = 0; i < LIMIT; i++) {
      state = state * 3 + 1;
      acc = acc + (state % 97);
      if (i % 64 === 0) {
        acc = acc - 7;
      }
    }

    console.log("O2_MUTABLE_LOOP_RESULT", state, acc);
  `);
  try {
    const outO0 = join(dir, "out-o0");
    const outO2 = join(dir, "out-o2");

    const compileO0 = compileWithCli(entry, outO0, ["-O0"]);
    expect(compileO0.status).toBe(0);
    const compileO2 = compileWithCli(entry, outO2, ["-O2"]);
    expect(compileO2.status).toBe(0);

    const runO0 = runBinary(outO0);
    const runO2 = runBinary(outO2);
    expect(runO0.status).toBe(0);
    expect(runO2.status).toBe(0);

    const stripAnsi = (s: string): string => s.replace(/\x1b\[[0-9;]*m/g, "");
    const parseResultLine = (output: string): string => {
      const plain = stripAnsi(output);
      const m = plain.match(/O2_MUTABLE_LOOP_RESULT[^\n]*/);
      return m ? m[0]!.trim() : "";
    };

    const o0Result = parseResultLine(runO0.output);
    const o2Result = parseResultLine(runO2.output);

    expect(o0Result).not.toBe("");
    expect(o2Result).not.toBe("");
    expect(o2Result).toBe(o0Result);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI valida --opt-level inválido", () => {
  const { dir, entry } = createTempEntry(`
    const x = 1;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output, ["--opt-level=OX"]);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("Invalid --opt-level value");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("optimizer verifier detecta SSA inválido (fail-fast base)", () => {
  const errors = verifyMirProgram({
    functions: [
      {
        name: "bad",
        entry: "entry",
        blocks: [
          {
            id: "entry",
            phis: [],
            instructions: [],
            terminator: {
              kind: "branch",
              cond: "%undef",
              thenTarget: "then",
              elseTarget: "else",
            },
          },
          { id: "then", phis: [], instructions: [], terminator: { kind: "return" } },
          { id: "else", phis: [], instructions: [], terminator: { kind: "return" } },
        ],
      },
    ],
  });
  expect(errors.length).toBeGreaterThan(0);
  expect(errors.join("\n")).toContain("[ssa]");
});

test("switch dentro de função em callback de it compila e executa sem símbolo externo", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    function runSwitch(): number {
      const op = 2;
      let matched = 0;
      switch (op) {
        case 2:
          matched = 2;
          break;
        default:
          matched = -1;
      }
      return matched;
    }

    describe("suite", () => {
      it("switch", () => {
        expect(runSwitch()).toBe(2);
        console.log("SWITCH_IN_FUNCTION_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("SWITCH_IN_FUNCTION_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("while com variável local dentro de função em it compila e executa", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    function runWhile(): number {
      let n = 0;
      let sum = 0;
      while (n < 3) {
        sum = sum + n;
        n = n + 1;
      }
      return sum;
    }

    describe("suite", () => {
      it("while", () => {
        expect(runWhile()).toBe(3);
        console.log("WHILE_IN_FUNCTION_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("WHILE_IN_FUNCTION_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("for...in sobre objeto local dentro de função em it compila e executa", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    function runForInObject(): number {
      const obj = { a: 1, b: 2 };
      let count = 0;
      for (const key in obj) {
        count = count + 1;
        console.log("FORIN_KEY", key);
      }
      return count;
    }

    describe("suite", () => {
      it("forin", () => {
        expect(runForInObject()).toBe(2);
        console.log("FORIN_IN_FUNCTION_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("FORIN_IN_FUNCTION_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("for...of sobre array local dentro de função em it compila e executa", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    function runForOfArray(): number {
      const arr = [10, 20];
      let sum = 0;
      for (const item of arr) {
        sum = sum + item;
        console.log("FOROF_ITEM", item);
      }
      return sum;
    }

    describe("suite", () => {
      it("forof", () => {
        expect(runForOfArray()).toBe(30);
        console.log("FOROF_IN_FUNCTION_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("FOROF_IN_FUNCTION_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("módulos locais: export class e import named de classe compila e executa", () => {
  const { dir, entry } = createTempProject(
    {
      "user.ts": `
        export class User {
          static value = 40;
          static sum(a: number, b: number): number {
            return a + b;
          }
        }
      `,
      "index.ts": `
        import { console } from "native:console";
        import { describe, it, expect } from "native:test";
        import { User } from "./user";

        describe("module-class", () => {
          it("named-class", () => {
            expect(User.sum(User.value, 2)).toBe(42);
            console.log("MODULE_CLASS_OK");
          });
        });
      `,
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("MODULE_CLASS_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("classes gerais: instancia, herança, estático herdado e super executam entre módulos", () => {
  const { dir, entry } = createTempProject(
    {
      "base.ts": `
        export class Base {
          static baseLabel = "base";
          baseValue = 1;

          constructor(value = 2) {
            this.baseValue = value;
          }

          sum(n: number): number {
            return this.baseValue + n;
          }
        }
      `,
      "child.ts": `
        import { Base } from "./base";

        export class Child extends Base {
          static childLabel = "child";
          childValue = 3;

          constructor() {
            super(4);
            this.childValue += 1;
          }

          sum(n: number): number {
            return super.sum(n) + this.childValue;
          }
        }
      `,
      "index.ts": `
        import { console } from "native:console";
        import { describe, it, expect } from "native:test";
        import { Base } from "./base";
        import { Child } from "./child";

        describe("class-runtime", () => {
          it("inherits and extracts methods", () => {
            expect(Base.baseLabel).toBe("base");
            expect(Child.baseLabel).toBe("base");
            expect(Child.childLabel).toBe("child");

            const child = new Child();
            expect(child.baseValue).toBe(4);
            expect(child.childValue).toBe(4);
            expect(child.sum(5)).toBe(13);
            console.log("CLASSES_RUNTIME_OK");
          });
        });
      `,
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("CLASSES_RUNTIME_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("classes gerais: cadeia A<-B<-C e unbound method sem auto-bind executam", () => {
  const { dir, status } = compileFixture(
    checkFixture("class_extends_chain_unbound.ts"),
  );
  try {
    expect(status).toBe(0);
    const runResult = runBinary(join(dir, "out"));
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("CLASS_EXTENDS_CHAIN_UNBOUND_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("classe top-level compila com visibilidade explícita", () => {
  const { dir, status, output } = compileFixture(checkFixture("class_visibility.ts"));
  try {
    expect(status).toBe(0);
    expect(output).toContain("Built:");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: super fora de classe derivada falha compilação", () => {
  const { dir, entry } = createTempEntry(`
    import { describe, it, expect } from "native:test";

    class Base {
      greet(): number {
        return 1;
      }
    }

    class Broken {
      greet(): number {
        return super.greet();
      }
    }

    describe("suite", () => {
      it("noop", () => {
        expect(1).toBe(1);
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("super");
    expect(compileResult.output).toContain("classes derivadas");
    expect(compileResult.output).toContain("[strict]");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: constructor derivado exige super antes de this", () => {
  const { dir, entry } = createTempEntry(`
    import { describe, it, expect } from "native:test";

    class Base {
      value = 1;
    }

    class Broken extends Base {
      constructor() {
        this.value = 2;
        super();
      }
    }

    describe("suite", () => {
      it("noop", () => {
        expect(1).toBe(1);
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("super(...)");
    expect(compileResult.output).toContain("this");
    expect(compileResult.output).toContain("[strict]");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("TS Native Strong: private/protected fora do escopo falham compilação", () => {
  const { dir, entry } = createTempEntry(`
    import { describe, it, expect } from "native:test";

    class Base {
      private secret = 3;
      protected token = 2;
    }

    class Derived extends Base {
      public readToken(): number {
        return this.token;
      }
    }

    describe("suite", () => {
      it("noop", () => {
        const base = new Base();
        expect(base.secret + base.token).toBe(5);
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("private member");
    expect(compileResult.output).toContain("protected member");
    expect(compileResult.output).toContain("[strict]");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("classes gerais: basic, constructor+fields, static members, extends, visibility e class expression compila", () => {
  const cases = [
    checkFixture("class_basic.ts"),
    checkFixture("class_constructor_fields.ts"),
    checkFixture("class_static_members.ts"),
    checkFixture("class_extends.ts"),
    checkFixture("class_visibility.ts"),
    checkFixture("class_expression.ts"),
  ];
  const dirs: string[] = [];
  try {
    for (const relPath of cases) {
      const { dir, status, output } = compileFixture(relPath);
      dirs.push(dir);
      expect(status).toBe(0);
      expect(output).toContain("Built:");
    }
  } finally {
    for (const dir of dirs) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("classes gerais: export/import de classe compila em múltiplos arquivos", () => {
  const dir = mkdtempSync(join(tmpdir(), "ntsc-class-export-import-"));
  try {
    const compileResult = compileWithCli(
      resolve(ROOT, checkFixtureNested("classes", "class_export_import", "index.ts")),
      join(dir, "out"),
    );
    expect(compileResult.status).toBe(0);
    expect(compileResult.output).toContain("Built:");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("classes gerais: misuse de private/protected vira diagnóstico estrito", () => {
  const diagnostics = collectStrictDiagnosticsForFixture(checkFixture("class_visibility_misuse.ts"));
  expect(diagnostics).toEqual(
    expect.arrayContaining([
      expect.stringContaining('private member "secret" de Parent só é acessível dentro de classe'),
      expect.stringContaining('protected member "middle" de Parent só é acessível dentro de classe'),
    ]),
  );
});

test("classes gerais: constructor derivado exige super antes de this", () => {
  const diagnostics = collectStrictDiagnosticsForFixture(checkFixture("class_this_before_super.ts"));
  expect(diagnostics).toEqual(
    expect.arrayContaining([
      expect.stringContaining(
        "constructor de classe derivada exige `super(...)` antes do primeiro uso de `this`",
      ),
    ]),
  );
});

test("classes gerais: chamar classe sem new vira diagnóstico estrito", () => {
  const diagnostics = collectStrictDiagnosticsForFixture(checkFixture("class_call_without_new.ts"));
  expect(diagnostics).toEqual(
    expect.arrayContaining([
      expect.stringContaining('classe "User" deve ser instanciada com `new User(...)`'),
    ]),
  );
});

test("classes gerais: subset fora do contrato vira diagnóstico estrito", () => {
  const diagnostics = collectStrictDiagnosticsForFixture(checkFixture("class_invalid_subset.ts"));
  expect(diagnostics).toEqual(
    expect.arrayContaining([
      expect.stringContaining("decorators fora de native:jni ainda não são suportados"),
      expect.stringContaining("nome de membro calculado em classe só com uma constante"),
    ]),
  );
});

// Class accessors are supported (fixture language_class_accessors).
test("classes gerais: accessors de classe não viram diagnóstico estrito", () => {
  const diagnostics = collectStrictDiagnosticsForFixture(checkFixture("class_invalid_subset.ts"));
  expect(diagnostics.some((message) => message.includes("accessors ainda não são suportados"))).toBe(false);
});

// Both are supported (fixtures language_private_names and language_static_blocks).
test("classes gerais: `#privados` e `static { }` de classe não viram diagnóstico estrito", () => {
  const diagnostics = collectStrictDiagnosticsForFixture(checkFixture("class_invalid_subset.ts"));
  expect(diagnostics.some((message) => message.includes("#") || message.includes("static"))).toBe(false);
});

// `get` and `set` of an object literal are supported (fixture language_object_accessors), but not in every literal.
test("get/set em object literal: junto de `...` e com chave que não é constante são recusados com o que escrever", () => {
  const { dir, entry } = createTempEntry(`
    const base = { a: 1 };
    const key: string = "k";
    export const spread = { ...base, get b() { return 2; } };
    export const computed = { get [key]() { return 3; } };
    export const plain = { get b() { return 2; }, set b(_: number) {} };
  `);
  try {
    const diagnostics = collectStrictDiagnosticsForFixture(entry).filter((message) => message.includes("get/set"));
    expect(diagnostics.length).toBe(2);
    expect(diagnostics[0]).toContain("Object.assign");
    expect(diagnostics[1]).toContain("constante");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The order of the modules is in the fixture modules_top_level_await; these end the program, with the codes of Node.
test("await no topo do módulo: o que nunca termina sai com 13, e a rejeição que ninguém trata com 1", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import process from "native:process";
    console.log("BEFORE");
    if (process.argv.length > 2) await Promise.reject(new RangeError("REFUSED"));
    await new Promise<void>(() => {});
    console.log("AFTER");
    export {};
  `);
  try {
    const output = join(dir, "out");
    expect(compileWithCli(entry, output).status).toBe(0);
    const unsettled = spawnSync(output, [], { encoding: "utf8" }), refused = spawnSync(output, ["refuse"], { encoding: "utf8" });
    expect([unsettled.status, unsettled.stdout]).toEqual([13, "BEFORE\n"]);
    expect(unsettled.stderr).toContain("unsettled top-level await");
    expect(refused.status).toBe(1);
    expect(refused.stderr + refused.stdout).toContain("REFUSED");
    expect(refused.stdout).not.toContain("AFTER");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("interface/type top-level são apagáveis e não quebram compilação", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    interface User { id: number }
    type UserId = number;

    describe("suite", () => {
      it("type-only", () => {
        const id: UserId = 1;
        expect(id).toBe(1);
        console.log("TYPE_ONLY_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("TYPE_ONLY_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("declare statement não gera runtime e não quebra compilação", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    declare const EXTERNAL_VALUE: number;

    describe("suite", () => {
      it("declare-only", () => {
        expect(1).toBe(1);
        console.log("DECLARE_ONLY_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("DECLARE_ONLY_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("&& e || respeitam short-circuit e retornam valor do operando", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    function numberValue(value: number): number { return value; }

    describe("suite", () => {
      it("logical", () => {
        let calls = 0;

        const a = numberValue(0) && (calls = calls + 1);
        const b = numberValue(1) || (calls = calls + 1);
        const c = numberValue(2) && 5;
        const d = numberValue(0) || 7;

        expect(calls).toBe(0);
        expect(a).toBe(0);
        expect(b).toBe(1);
        expect(c).toBe(5);
        expect(d).toBe(7);
        console.log("LOGICAL_SHORT_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("LOGICAL_SHORT_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("truthiness em if para string e número segue comportamento esperado", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    function numberValue(value: number): number { return value; }
    function stringValue(value: string): string { return value; }

    describe("suite", () => {
      it("truthiness", () => {
        let score = 0;

        if (stringValue("")) {
          score = score + 100;
        } else {
          score = score + 1;
        }

        if (stringValue("a")) {
          score = score + 2;
        } else {
          score = score + 200;
        }

        if (numberValue(0)) {
          score = score + 300;
        } else {
          score = score + 4;
        }

        if (numberValue(-1)) {
          score = score + 8;
        } else {
          score = score + 400;
        }

        expect(score).toBe(15);
        console.log("TRUTHINESS_IF_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("TRUTHINESS_IF_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("?? preserva 0/false e aplica fallback para null/undefined", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    function maybeNumber(value: number | null | undefined): number | null | undefined { return value; }
    function maybeBoolean(value: boolean | undefined): boolean | undefined { return value; }

    describe("suite", () => {
      it("nullish", () => {
        const a = maybeNumber(0) ?? 7;
        const b = maybeBoolean(false) ?? 7;
        const c = maybeNumber(null) ?? 7;
        const d = maybeNumber(undefined) ?? 7;
        expect(a).toBe(0);
        expect(b).toBe(false);
        expect(c).toBe(7);
        expect(d).toBe(7);
        console.log("NULLISH_TAGS_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("NULLISH_TAGS_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Value Core mantém contrato consolidado de nullish, truthy e operadores lógicos", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    function maybeNumber(value: number | null | undefined): number | null | undefined { return value; }
    function maybeBoolean(value: boolean | undefined): boolean | undefined { return value; }
    function numberValue(value: number): number { return value; }
    function stringValue(value: string): string { return value; }

    describe("value-core-contract", () => {
      it("semântica base", () => {
        const a = maybeNumber(0) ?? 9;
        const b = maybeBoolean(false) ?? 9;
        const c = maybeNumber(null) ?? 9;
        const d = maybeNumber(undefined) ?? 9;
        const e = numberValue(0) && 5;
        const f = numberValue(7) || 5;

        let score = 0;
        if (stringValue("")) {
          score = score + 100;
        } else {
          score = score + 2;
        }
        if (stringValue("x")) {
          score = score + 4;
        } else {
          score = score + 200;
        }

        expect(a).toBe(0);
        expect(b).toBe(false);
        expect(c).toBe(9);
        expect(d).toBe(9);
        expect(e).toBe(0);
        expect(f).toBe(7);
        expect(score).toBe(6);
        console.log("VALUE_CORE_CONTRACT_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("VALUE_CORE_CONTRACT_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("typeof cobre literais, binding ausente e runtime pelo Value model", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    declare const missingBinding: unknown;

    function callback(): number {
      return 1;
    }

    function choose(tag: number) {
      if (tag === 0) return 1.25;
      if (tag === 1) return "text";
      if (tag === 2) return false;
      if (tag === 3) return null;
      if (tag === 4) return undefined;
      if (tag === 5) return { value: 1 };
      if (tag === 6) return [1, 2];
      return callback;
    }

    describe("typeof", () => {
      it("static-and-runtime", () => {
        expect(typeof 1).toBe("number");
        expect(typeof 1.25).toBe("number");
        expect(typeof true).toBe("boolean");
        expect(typeof "x").toBe("string");
        expect(typeof null).toBe("object");
        expect(typeof undefined).toBe("undefined");
        expect(typeof callback).toBe("function");
        expect(typeof new Error("x")).toBe("object");
        expect(typeof missingBinding).toBe("undefined");

        expect(typeof choose(0)).toBe("number");
        expect(typeof choose(1)).toBe("string");
        expect(typeof choose(2)).toBe("boolean");
        expect(typeof choose(3)).toBe("object");
        expect(typeof choose(4)).toBe("undefined");
        expect(typeof choose(5)).toBe("object");
        expect(typeof choose(6)).toBe("object");
        expect(typeof choose(7)).toBe("function");
        expect("kind:" + typeof choose(1)).toBe("kind:string");
        console.log("TYPEOF_VALUE_MODEL_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("TYPEOF_VALUE_MODEL_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("typeof de expressão constante é dobrado já em O0, sem caminho dinâmico", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    console.log("TYPEOF_FOLD", typeof (1 + 2));
  `);
  try {
    const o0 = compile({ entry, optLevel: "O0" });
    expect(o0.success).toBe(true);
    expect(o0.ir).not.toContain(".L_typeof_");

    const o1 = compile({ entry, optLevel: "O1" });
    expect(o1.success).toBe(true);
    expect(o1.ir).toContain("TYPEOF_FOLD");
    expect(o1.ir).toContain("number");
    expect(o1.ir).not.toContain(".L_typeof_");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sintaxe apagável de expressão (as/satisfies/!/parênteses) compila e executa", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    type Box = { value: number };

    describe("suite", () => {
      it("erasable-expression", () => {
        const a = (1 as number);
        const b = ({ value: 2 } satisfies Box);
        const maybe: Box | null = { value: 3 };
        const c = maybe!.value;
        const d = (a + 1);

        expect(a).toBe(1);
        expect(b.value).toBe(2);
        expect(c).toBe(3);
        expect(d).toBe(2);
        console.log("ERASABLE_EXPR_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("ERASABLE_EXPR_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("módulos locais: import named básico compila e executa", () => {
  const { dir, entry } = createTempProject(
    {
      "math.ts": `
        export const base = 40;
        export function sum(a: number, b: number): number { return a + b; }
      `,
      "index.ts": `
        import { console } from "native:console";
        import { describe, it, expect } from "native:test";
        import { base, sum } from "./math";

        describe("module", () => {
          it("named", () => {
            expect(sum(base, 2)).toBe(42);
            console.log("MODULE_NAMED_OK");
          });
        });
      `,
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("MODULE_NAMED_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("módulos locais: import named com alias compila e executa", () => {
  const { dir, entry } = createTempProject(
    {
      "math.ts": `
        export const base = 40;
        export function sum(a: number, b: number): number { return a + b; }
      `,
      "index.ts": `
        import { console } from "native:console";
        import { describe, it, expect } from "native:test";
        import { base as seed, sum as add } from "./math";

        describe("module", () => {
          it("alias", () => {
            expect(add(seed, 2)).toBe(42);
            console.log("MODULE_ALIAS_OK");
          });
        });
      `,
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("MODULE_ALIAS_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("módulos locais: export alias (export { local as exposed }) compila e executa", () => {
  const { dir, entry } = createTempProject(
    {
      "math.ts": `
        const base = 40;
        function sum(a: number, b: number): number { return a + b; }
        export { base as answer, sum as plus };
      `,
      "index.ts": `
        import { console } from "native:console";
        import { describe, it, expect } from "native:test";
        import { answer, plus } from "./math";

        describe("module", () => {
          it("export-alias", () => {
            expect(plus(answer, 2)).toBe(42);
            console.log("MODULE_EXPORT_ALIAS_OK");
          });
        });
      `,
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("MODULE_EXPORT_ALIAS_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("captura global em callback de it não perde declaração", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    const base = 40;
    function sum(a: number, b: number): number {
      return a + b;
    }

    describe("suite", () => {
      it("global-capture", () => {
        expect(sum(base, 2)).toBe(42);
        console.log("GLOBAL_CAPTURE_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("GLOBAL_CAPTURE_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("P1: ciclo de import falha com diagnóstico explícito", () => {
  const { dir, entry } = createTempProject(
    {
      "a.ts": `
        import { b } from "./b";
        export const a = b + 1;
      `,
      "b.ts": `
        import { a } from "./a";
        export const b = a + 1;
      `,
      "index.ts": `
        import { a } from "./a";
        const out = a;
      `,
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("ciclo de import não suportado");
    expect(compileResult.output).toContain("[compile]");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("P1: inicialização de módulos segue ordem determinística por dependência", () => {
  const { dir, entry } = createTempProject(
    {
      "a.ts": `
        import { console } from "native:console";
        console.log("MODULE_INIT_A");
        export const a = 1;
      `,
      "b.ts": `
        import { console } from "native:console";
        import { a } from "./a";
        console.log("MODULE_INIT_B", a);
        export const b = a + 1;
      `,
      "index.ts": `
        import { console } from "native:console";
        import { describe, it, expect } from "native:test";
        import { b } from "./b";

        describe("module-order", () => {
          it("runs dependency init before consumer", () => {
            expect(b).toBe(2);
            console.log("MODULE_ORDER_OK");
          });
        });
      `,
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    const idxA = runResult.output.indexOf("MODULE_INIT_A");
    const idxB = runResult.output.indexOf("MODULE_INIT_B");
    const idxOk = runResult.output.indexOf("MODULE_ORDER_OK");
    expect(idxA).toBeGreaterThanOrEqual(0);
    expect(idxB).toBeGreaterThanOrEqual(0);
    expect(idxOk).toBeGreaterThanOrEqual(0);
    expect(idxA).toBeLessThan(idxB);
    expect(idxB).toBeLessThan(idxOk);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("P2: default import/export nomeado compila e executa", () => {
  const { dir, entry } = createTempProject(
    {
      "math.ts": `
        export default function sum(a: number, b: number): number {
          return a + b;
        }
      `,
      "index.ts": `
        import { console } from "native:console";
        import { describe, it, expect } from "native:test";
        import add from "./math";

        describe("module-default", () => {
          it("uses default export", () => {
            expect(add(40, 2)).toBe(42);
            console.log("MODULE_DEFAULT_OK");
          });
        });
      `,
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("MODULE_DEFAULT_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("P2: default import via export alias (export { local as default }) compila e executa", () => {
  const { dir, entry } = createTempProject(
    {
      "math.ts": `
        const add = (a: number, b: number): number => a + b;
        export { add as default };
      `,
      "index.ts": `
        import { console } from "native:console";
        import { describe, it, expect } from "native:test";
        import run from "./math";

        describe("module-default-alias", () => {
          it("uses export alias as default", () => {
            expect(run(39, 3)).toBe(42);
            console.log("MODULE_DEFAULT_ALIAS_OK");
          });
        });
      `,
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("MODULE_DEFAULT_ALIAS_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("P2: namespace import compila e executa", () => {
  const { dir, entry } = createTempProject(
    {
      "math.ts": `
        export const base = 40;
        export function sum(a: number, b: number): number { return a + b; }
      `,
      "index.ts": `
        import { console } from "native:console";
        import { describe, it, expect } from "native:test";
        import * as math from "./math";

        describe("module-namespace", () => {
          it("resolves namespace object", () => {
            expect(math.sum(math.base, 2)).toBe(42);
            console.log("MODULE_NAMESPACE_OK");
          });
        });
      `,
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("MODULE_NAMESPACE_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("P2: re-export named com from compila e executa", () => {
  const { dir, entry } = createTempProject(
    {
      "a.ts": `
        export const base = 40;
        export function inc(v: number): number { return v + 2; }
      `,
      "b.ts": `
        export { base as seed, inc } from "./a";
      `,
      "index.ts": `
        import { console } from "native:console";
        import { describe, it, expect } from "native:test";
        import { seed, inc } from "./b";

        describe("module-reexport", () => {
          it("resolves re-exported bindings", () => {
            expect(inc(seed)).toBe(42);
            console.log("MODULE_REEXPORT_OK");
          });
        });
      `,
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("MODULE_REEXPORT_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("export type * from não deixa nada no programa", () => {
  const { dir, entry } = createTempProject(
    {
      "a.ts": "export interface Size { width: number }",
      "b.ts": 'export type * from "./a";\nexport const base = 40;',
      "index.ts": 'import { console } from "native:console";\nimport { base, type Size } from "./b";\nconst size: Size = { width: base + 2 };\nconsole.log("WIDTH=" + size.width);',
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    expect(compileWithCli(entry, output).status).toBe(0);
    expect(runBinary(output).output).toContain("WIDTH=42");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("P2: export * from falha com diagnóstico explícito", () => {
  const { dir, entry } = createTempProject(
    {
      "a.ts": `
        export const base = 40;
      `,
      "b.ts": `
        export * from "./a";
      `,
      "index.ts": `
        import { base } from "./b";
        const out = base;
      `,
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("export * from não suportado no P2");
    expect(compileResult.output).toContain("[compile]");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// `export default <expressão>` é suportado (fixture module_default_expression);
// função e classe anônimas continuam fora do P2.
test("P2: export default de função anônima falha com diagnóstico explícito", () => {
  const { dir, entry } = createTempProject(
    {
      "math.ts": `
        export default function (a: number, b: number) { return a + b; }
      `,
      "index.ts": `
        import add from "./math";
        const out = add;
      `,
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("default export suporta");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("P1: identificador não resolvido falha em compilação (sem depender do linker)", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    describe("suite", () => {
      it("unresolved", () => {
        expect(notDeclared + 1).toBe(2);
        console.log("UNRESOLVED");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(compileResult.output).toContain("TS2304: Cannot find name 'notDeclared'.");
    expect(compileResult.output).toContain("Compilation failed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("string equality local com ===/!== compila e executa", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    function verifyMarker(value: string): void {
      expect(value === "import").toBe(true);
      expect(value !== "").toBe(true);
    }

    describe("suite", () => {
      it("string-local", () => {
        const marker = "import";
        verifyMarker(marker);
        console.log("STRING_EQ_LOCAL_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("STRING_EQ_LOCAL_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("string equality importada com ===/!== compila e executa", () => {
  const { dir, entry } = createTempProject(
    {
      "message.ts": `
        export const marker = "import";
      `,
      "index.ts": `
        import { console } from "native:console";
        import { describe, it, expect } from "native:test";
        import { marker } from "./message";

        function verifyMarker(value: string): void {
          expect(value === "import").toBe(true);
          expect(value !== "").toBe(true);
        }

        describe("suite", () => {
          it("string-import", () => {
            verifyMarker(marker);
            console.log("STRING_EQ_IMPORT_OK");
          });
        });
      `,
    },
    "index.ts",
  );
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("STRING_EQ_IMPORT_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("função com frame denso mantém valores determinísticos", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    function denseFrameMath(seed: number): number {
      const a0 = seed + 0;
      const a1 = seed + 1;
      const a2 = seed + 2;
      const a3 = seed + 3;
      const a4 = seed + 4;
      const a5 = seed + 5;
      const a6 = seed + 6;
      const a7 = seed + 7;
      const a8 = seed + 8;
      const a9 = seed + 9;
      const a10 = seed + 10;
      const a11 = seed + 11;
      const a12 = seed + 12;
      const a13 = seed + 13;
      const a14 = seed + 14;
      const a15 = seed + 15;
      const a16 = seed + 16;
      const a17 = seed + 17;
      const a18 = seed + 18;
      const a19 = seed + 19;
      const a20 = seed + 20;
      const sum = a0 + a1 + a2 + a3 + a4 + a5 + a6 + a7 + a8 + a9 + a10 + a11 + a12 + a13 + a14 + a15 + a16 + a17 + a18 + a19 + a20;
      const band = 5 & 3;
      const bor = 5 | 3;
      const bxor = 5 ^ 3;
      return sum + band + bor + bxor;
    }

    describe("suite", () => {
      it("frame-stability", () => {
        expect(denseFrameMath(1)).toBe(245);
        console.log("FRAME_STABILITY_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("FRAME_STABILITY_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("console com payload de catch (e / e.message) não crasha", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    import { describe, it, expect } from "native:test";

    describe("suite", () => {
      it("exception-console-safe", () => {
        try { throw "string"; } catch (e) { console.log("SAFE_THROW_STRING", e); }
        try { throw new Error("boom"); } catch (e) { console.log("SAFE_THROW_ERROR_RAW", e); if (e instanceof Error) console.log("SAFE_THROW_ERROR_MSG", e.message); else throw e; }
        try { throw 42; } catch (e) { console.log("SAFE_THROW_NUMBER", e); }
        expect(1).toBe(1);
        console.log("EXCEPTION_CONSOLE_SAFE_OK");
      });
    });
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(runResult.output).toContain("EXCEPTION_CONSOLE_SAFE_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("async_basic: fast-path síncrono e awaits encadeados retornam resultado correto", () => {
  const entry = resolve(ROOT, checkFixture("async_basic.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-async-basic-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    const stdout = stripAnsi(runResult.output);
    expect(stdout).toContain("ASYNC_TASK_CREATED");
    expect(stdout).toContain("ASYNC_BASIC_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("async_advanced: múltiplos estados, dependência encadeada e branch condicional", () => {
  const entry = resolve(ROOT, checkFixture("async_advanced.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-async-advanced-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    const stdout = stripAnsi(runResult.output);
    expect(stdout).toContain("PIPELINE_OK");
    expect(stdout).toContain("CHAINED_OK");
    expect(stdout).toContain("MULTI_PARAM_OK");
    expect(stdout).toContain("ASYNC_ADVANCED_DONE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("async_return_await: return await preserva semântica no subset canônico", () => {
  const entry = resolve(ROOT, checkFixture("async_return_await.ts"));
  const dir = mkdtempSync(join(tmpdir(), "ntsc-async-return-await-"));
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    const stdout = stripAnsi(runResult.output);
    expect(stdout).toContain("ASYNC_RETURN_AWAIT_OK");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("async: await dentro de bloco aninhado roda com a semântica do JS", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    async function one(): Promise<number> { return 1; }
    async function nested(flag: boolean): Promise<number> {
      if (flag) {
        const x = await one();
        return x + 1;
      }
      return 0;
    }
    async function run(): Promise<void> {
      console.log("NESTED_AWAIT=" + (await nested(true)) + "," + (await nested(false)));
    }
    run();
    console.log("SYNC_FIRST");
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(stripAnsi(runResult.output).trim().split("\n")).toEqual(["SYNC_FIRST", "NESTED_AWAIT=2,0"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("async: função async aninhada é uma tarefa como qualquer outra", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";
    function outer(): Promise<number> {
      async function inner(): Promise<number> { await 0; return 41 + 1; }
      return inner();
    }
    async function run(): Promise<void> { console.log("NESTED_ASYNC=" + (await outer())); }
    run();
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = runBinary(output);
    expect(runResult.status).toBe(0);
    expect(stripAnsi(runResult.output)).toContain("NESTED_ASYNC=42");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:ffi compila wrappers top-level para libc", () => {
  const { dir, entry } = createTempEntry(`
    import { foreign, type voidptr, type usize } from "native:ffi";
    const libc = foreign.lib("c");
    const malloc = libc.fn<(size: usize) => voidptr>("malloc");
    const free = libc.fn<(value: voidptr) => void>("free");
    const mem = malloc(64);
    free(mem);
  `);
  try {
    const result = compile({ entry });
    expect(result.success).toBe(true);
    expect(result.ir).toContain("malloc");
    expect(result.ir).toContain("free");
    expect(result.ir).not.toContain("foreign.lib");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:ffi aceita bibliotecas EGL/GLES para o host Android", () => {
  const { dir, entry } = createTempEntry(`
    import { foreign, type i32, type voidptr } from "native:ffi";
    const egl = foreign.lib("EGL");
    const gles = foreign.lib("GLESv3");
    const eglGetDisplay = egl.fn<(displayId: voidptr) => voidptr>("eglGetDisplay");
    const eglInitialize = egl.fn<(display: voidptr, major: voidptr, minor: voidptr) => i32>("eglInitialize");
    const glViewport = gles.fn<(x: i32, y: i32, width: i32, height: i32) => void>("glViewport");
    export const keepEglGetDisplay = eglGetDisplay;
    export const keepEglInitialize = eglInitialize;
    export const keepGlViewport = glViewport;
  `);
  try {
    const result = compile({ entry });
    expect(result.success).toBe(true);
    expect(result.ir).toContain("eglGetDisplay");
    expect(result.ir).toContain("eglInitialize");
    expect(result.ir).toContain("glViewport");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:ffi compila `foreign.table(\"jni\")` com a surface TS canônica", () => {
  const { dir, entry } = createTempEntry(`
    import { foreign, type opaque, type utf8, type voidptr, type usize } from "native:ffi";
    type JNIEnv = opaque<"JNIEnv">;
    type jclass = opaque<"jclass">;
    type jmethodID = opaque<"jmethodID">;
    type jstring = opaque<"jstring">;
    const jni = foreign.table("jni", { receiver: 0 });
    const FindClass = jni.fn<(env: JNIEnv, name: utf8) => jclass>("FindClass");
    const GetMethodID = jni.fn<(env: JNIEnv, cls: jclass, name: utf8, sig: utf8) => jmethodID>("GetMethodID");
    const GetStringUTFChars = jni.fn<(env: JNIEnv, value: jstring, isCopy: voidptr) => utf8>("GetStringUTFChars");
    const ReleaseStringUTFChars = jni.fn<(env: JNIEnv, value: jstring, chars: utf8) => void>("ReleaseStringUTFChars");
    const RegisterNatives = jni.fn<(env: JNIEnv, cls: jclass, entries: voidptr, count: usize) => number>("RegisterNatives");
    export const keepFindClass = FindClass;
    export const keepGetMethodID = GetMethodID;
    export const keepGetStringUTFChars = GetStringUTFChars;
    export const keepReleaseStringUTFChars = ReleaseStringUTFChars;
    export const keepRegisterNatives = RegisterNatives;
  `);
  try {
    const result = compile({ entry });
    expect(result.success).toBe(true);
    expect(result.ir).toContain("FindClass");
    expect(result.ir).toContain("GetMethodID");
    expect(result.ir).toContain("GetStringUTFChars");
    expect(result.ir).toContain("ReleaseStringUTFChars");
    expect(result.ir).toContain("RegisterNatives");
    expect(result.ir).not.toContain("foreign.table");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:ffi falha cedo para `.var<T>(...)` no V1", () => {
  const { dir, entry } = createTempEntry(`
    import { foreign, type ptr } from "native:ffi";
    const libc = foreign.lib("c");
    const environ = libc.var<ptr<"char">>("environ");
    export const keep = environ;
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).not.toBe(0);
    expect(stripAnsi(compileResult.output)).toContain("`.var<T>(...)` ainda não está implementado");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:ffi fase 0 mantém fixtures host C mínimas para macrofases", () => {
  const root = resolve(ROOT, FIXTURES_LABS_NATIVE_FFI_ROOT);
  const header = readFileSync(resolve(root, "host-phase0.h"), "utf8");
  const source = readFileSync(resolve(root, "host-phase0.c"), "utf8");

  expect(header).toContain("int64_t ffi_i64_echo(int64_t value);");
  expect(header).toContain("double ffi_f64_echo(double value);");
  expect(header).toContain(
    "ffi_phase0_pair_i32 ffi_struct_pair_i32_identity(ffi_phase0_pair_i32 value);",
  );
  expect(header).toContain("int32_t ffi_sum_i32(const int32_t* values, int32_t length);");
  expect(header).toContain("extern int32_t ffi_phase0_global_counter;");
  expect(header).toContain("typedef int32_t (*ffi_phase0_i32_callback)(int32_t value);");
  expect(header).toContain(
    "int32_t ffi_call_i32_callback(ffi_phase0_i32_callback callback, int32_t value);",
  );
  expect(header).toContain("int32_t ffi_sum9_i32(");
  expect(header).toContain("float ffi_sum9_f32_scaled(");
  expect(header).toContain("double ffi_mix_gp_fp_abi(");
  expect(header).toContain("const char* ffi_expect_utf8(const char* value);");
  expect(header).toContain("void* ffi_expect_ts_string_ref_shape(void* value);");
  expect(source).toContain("int32_t ffi_phase0_global_counter = 7;");
  expect(source).toContain("int32_t ffi_sum_i32(const int32_t* values, int32_t length) {");
  expect(source).toContain("int32_t ffi_sum9_i32(");
  expect(source).toContain("float ffi_sum9_f32_scaled(");
  expect(source).toContain("double ffi_mix_gp_fp_abi(");
  expect(source).toContain("return callback ? callback(value) : value;");

  const placeholders = [
    ["phase-native-jni.placeholder.ts", "native:jni-importable", "JNIEnv"],
    ["phase-branded-scalars.placeholder.ts", "branded-scalars", "jlong"],
    ["phase-auto-arrays.placeholder.ts", "ffi_sum_i32", "readonly number[]"],
    ["phase-layout-var.placeholder.ts", "ffi_phase0_global_counter", ".var<T>(...)"],
    ["phase-i64.placeholder.ts", "ffi_i64_echo", "bigint"],
    ["phase-f64.placeholder.ts", "ffi_f64_echo", "number"],
    ["phase-struct.placeholder.ts", "ffi_struct_pair_i32_identity", "ffi_phase0_pair_i32"],
    ["phase-callback.placeholder.ts", "ffi_call_i32_callback", "callback"],
    [
      "ffi-observability-boundary.placeholder.ts",
      "multi-arg f32/string dynamic probes require explicit ABI coverage",
      "unsafeManyFloats",
    ],
  ] as const;
  for (const [fileName, symbol, signatureHint] of placeholders) {
    const content = readFileSync(resolve(root, fileName), "utf8");
    expect(content).toContain('status: "placeholder"');
    expect(content).toContain(symbol);
    expect(content).toContain(signatureHint);
  }
});

test("native:ffi check rápido ffi/jni valida smokes e placeholders de macrofase", () => {
  const proc = spawnSync("bun", ["run", "scripts/compiler/check-ffi-jni.ts"], {
    cwd: resolve(ROOT),
    encoding: "utf8",
  });
  const output = `${proc.stdout ?? ""}${proc.stderr ?? ""}`;
  expect(proc.status ?? -1).toBe(0);
  expect(output).toContain("[check-ffi-jni] libc smoke: OK");
  expect(output).toContain("[check-ffi-jni] jni smoke: OK");
  expect(output).toContain("[check-ffi-jni] phase placeholders: OK");
  expect(output).toContain("[check-ffi-jni] future gates inventory: OK");
  expect(output).toContain("CHECK_FFI_JNI_OK");
});

test("native:function preserva argumentos alem do limite de registradores", () => {
  const { dir, entry } = createTempEntry(`
    function pickLast(
      a: number,
      b: number,
      c: number,
      d: number,
      e: number,
      f: number,
      g: number,
      h: number,
      i: number
    ): number {
      return a + b + c + d + e + f + g + h + i;
    }

    const actual = pickLast(1, 2, 3, 4, 5, 6, 7, 8, 9);
    if (actual !== 45) {
      throw new Error("bad many-arg direct call");
    }
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = spawnSync(output, [], { encoding: "utf8" });
    expect(`${runResult.stdout ?? ""}${runResult.stderr ?? ""}`).not.toContain(
      "bad many-arg direct call",
    );
    expect(runResult.status ?? -1).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:function closure preserva argumentos alem do limite de registradores", () => {
  const { dir, entry } = createTempEntry(`
    const pickLast = (
      a: number,
      b: number,
      c: number,
      d: number,
      e: number,
      f: number,
      g: number,
      h: number,
      i: number
    ): number => {
      return i * 100 + h * 10 + a;
    };

    const fn = pickLast;
    const actual = fn(1, 2, 3, 4, 5, 6, 7, 8, 9);
    if (actual !== 981) {
      throw new Error("bad many-arg closure call");
    }
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = spawnSync(output, [], { encoding: "utf8" });
    expect(`${runResult.stdout ?? ""}${runResult.stderr ?? ""}`).not.toContain(
      "bad many-arg closure call",
    );
    expect(runResult.status ?? -1).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("number bitwise ToInt32 preserva heap-double fracionario", () => {
  const { dir, entry } = createTempEntry(`
    const a = (0.815 * 1000) | 0;
    const b = (-0.261 * 1000) | 0;
    const c = (139.429 * 1000) | 0;
    const d = (72.125 * 1000) | 0;
    if (a !== 815) throw new Error("bad a " + a);
    if (b !== -261) throw new Error("bad b " + b);
    if (c !== 139429) throw new Error("bad c " + c);
    if (d !== 72125) throw new Error("bad d " + d);
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = spawnSync(output, [], { encoding: "utf8" });
    expect(`${runResult.stdout ?? ""}${runResult.stderr ?? ""}`).not.toContain("bad ");
    expect(runResult.status ?? -1).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("number arithmetic preserva HeapKind.Number fracionario em divisao e comparacao", () => {
  const { dir, entry } = createTempEntry(`
    import { console } from "native:console";

    interface NumberArrayBox {
      values: number[];
    }

    function flexLikeTarget(base: number, free: number, grow: number, total: number): number {
      return base + (free * grow) / total;
    }

    function clampRange(value: number, min: number, max: number): number {
      if (value < min) return min;
      if (value > max) return max;
      return value;
    }

    function makeBox(): NumberArrayBox {
      const values: number[] = [];
      let cursor = 80;
      cursor += flexLikeTarget(60, 160, 2, 3);
      values.push(cursor);
      return { values };
    }

    const growTwo = flexLikeTarget(60, 160, 2, 3);
    const growOne = flexLikeTarget(60, 160, 1, 3);
    if (growTwo < 166.6 || growTwo > 166.7) throw new Error("bad growTwo " + growTwo);
    if (growOne < 113.3 || growOne > 113.4) throw new Error("bad growOne " + growOne);
    if (clampRange(growTwo, 0, 1000000) > 167) throw new Error("bad clamp high");
    if (clampRange(133.333333333333, 300, 1000000) !== 300) throw new Error("bad clamp min");
    if (5.5 % 2 !== 1.5) throw new Error("bad positive mod");
    if (-5.5 % 2 !== -1.5) throw new Error("bad negative mod");

    let cursor = 80;
    cursor += growTwo;
    if (cursor < 246.6 || cursor > 246.7) throw new Error("bad cursor " + cursor);

    const values: number[] = [];
    values.push(cursor);
    if ((values[0] as number) < 246.6 || (values[0] as number) > 246.7) throw new Error("bad array");

    const boxed = makeBox();
    if ((boxed.values[0] as number) < 246.6 || (boxed.values[0] as number) > 246.7) throw new Error("bad object array");
    console.log("NUMBER_ARITHMETIC_FRACTIONAL_DONE");
  `);
  try {
    const output = join(dir, "out");
    const compileResult = compileWithCli(entry, output);
    expect(compileResult.status).toBe(0);
    const runResult = spawnSync(output, [], { encoding: "utf8" });
    const outputText = `${runResult.stdout ?? ""}${runResult.stderr ?? ""}`;
    expect(outputText).toContain("NUMBER_ARITHMETIC_FRACTIONAL_DONE");
    expect(outputText).not.toContain("bad ");
    expect(runResult.status ?? -1).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:ffi i32 converte heap-double por ToInt32 antes da chamada C", () => {
  const { dir, entry } = createTempEntry(`
    import { foreign, type i32 } from "native:ffi";
    const probe = foreign.lib("c").fn<(value: i32) => i32>("ntsc_ffi_probe_i32");

    export function triggerProbe(): i32 {
      const value = 0.815 * 1000;
      return probe(value);
    }
  `);
  try {
    const output = join(dir, "out");
    const result = compileWithCli(entry, output, [
      "--artifact=shared",
      "--platform=android",
    ]);
    expect(result.status).toBe(0);
    const asmPath = `${output}.s`;
    if (existsSync(asmPath)) {
      const asm = readFileSync(asmPath, "utf8");
      expect(asm).toContain("ntsc_value_to_i32_runtime:");
      expect(asm).toContain("bl ntsc_value_to_i32_runtime");
      expect(asm).toContain("fcvtzs x0, d0");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:ffi Android compila 9 parametros i32 sem depender de registrador TS x8", () => {
  const { dir, entry } = createTempEntry(`
    import { foreign, type i32 } from "native:ffi";
    const probe = foreign.lib("c").fn<(
      a: i32,
      b: i32,
      c: i32,
      d: i32,
      e: i32,
      f: i32,
      g: i32,
      h: i32,
      i: i32
    ) => i32>("ntsc_ffi_probe_many_i32");

    export function triggerProbe(): i32 {
      return probe(1, 2, 3, 4, 5, 6, 7, 8, 9);
    }
  `);
  try {
    const output = join(dir, "out");
    const result = compileWithCli(entry, output, [
      "--artifact=shared",
      "--platform=android",
    ]);
    expect(result.status).toBe(0);
    const asmPath = `${output}.s`;
    if (existsSync(asmPath)) {
      const asm = readFileSync(asmPath, "utf8");
      expect(asm).not.toContain("str x8, [x29, #-64]");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:ffi Android compila 9 parametros f32 sem float arg index out of range", () => {
  const { dir, entry } = createTempEntry(`
    import { foreign, type f32 } from "native:ffi";
    const probe = foreign.lib("c").fn<(
      a: f32,
      b: f32,
      c: f32,
      d: f32,
      e: f32,
      f: f32,
      g: f32,
      h: f32,
      i: f32
    ) => number>("ntsc_ffi_probe_many_f32");

    export function triggerProbe(): number {
      return probe(1, 2, 3, 4, 5, 6, 7, 8, 9);
    }
  `);
  try {
    const output = join(dir, "out");
    const result = compileWithCli(entry, output, [
      "--artifact=shared",
      "--platform=android",
    ]);
    const normalized = stripAnsi(result.output);
    expect(normalized).not.toContain("float arg index out of range");
    expect(result.status).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("arm64 stack pointer adjustment handles immediates above 4095", () => {
  const source = readFileSync(
    resolve(ROOT, "packages/ts-native-asm/src/arch/arm64.ts"),
    "utf8",
  );
  expect(source).toContain("function emitSpAdjust(");
  expect(source).toContain('op: "add" | "sub"');
  expect(source).toContain("arm64.movImm(lines, tmp, bytes);");
  expect(source).toContain('emitSpAdjust(lines, "sub", (localBytes + 15) & ~15);');
  expect(source).toContain('emitSpAdjust(lines, "sub", bytes, nextTemp);');
  expect(source).toContain('emitSpAdjust(lines, "add", bytes, nextTemp);');
  expect(source).not.toMatch(/lines\.push\(`sub sp, sp, #\$\{localBytes\}`\)/);
  expect(source).not.toMatch(/lines\.push\(`mov \$\{tmp\}, #\$\{bytes\}`\)/);
});

test("armv7 reserva spill de var regs pela pressao real da funcao", () => {
  const asm = buildAssembly({
    arch: "armv7",
    platform: "android",
    format: "elf",
    artifactMode: "shared",
  });
  asm.emitGlobalFunction("ntsc_armv7_var_spill_canary");
  asm.enterFrame(24);

  const regs = Array.from({ length: 68 }, () => asm.allocVarReg());
  for (let index = regs.length - 1; index >= 0; index--) {
    asm.releaseTemp(regs[index]!);
  }

  asm.leaveFrame();
  asm.ret();
  const assembly = asm.emit();
  // ARMv7 tem 3 var regs: 68 alocacoes pedem 65 slots de compatibilidade
  // de 8 bytes (520 bytes). Somados aos 24 bytes locais, o frame mede 544.
  expect(assembly).toContain("sub sp, sp, #544");
});

test("armv7 materializa ajuste de stack que nao cabe em imediato ARM", () => {
  const asm = buildAssembly({
    arch: "armv7",
    platform: "android",
    format: "elf",
    artifactMode: "shared",
  });
  asm.emitGlobalFunction("ntsc_armv7_large_frame_canary");
  asm.enterFrame(1272);
  asm.leaveFrame();
  asm.ret();

  const assembly = asm.emit();
  expect(assembly).toContain("movw r12, #1272");
  expect(assembly).toContain("sub sp, sp, r12");
  expect(assembly).not.toContain("sub sp, sp, #1272");
});

test("arm64 storeToReg preserva src em offset de frame grande", () => {
  const source = readFileSync(
    resolve(ROOT, "packages/ts-native-asm/src/arch/arm64.ts"),
    "utf8",
  );
  const storeStart = source.indexOf("storeToReg(lines, baseReg, offset, src, nextTemp)");
  const storeEnd = source.indexOf("loadGlobalAddress(lines, dst, label)", storeStart);
  expect(storeStart).toBeGreaterThanOrEqual(0);
  expect(storeEnd).toBeGreaterThan(storeStart);
  const storeSource = source.slice(storeStart, storeEnd);
  expect(storeSource).toContain("void nextTemp;");
  expect(storeSource).toContain("const srcUsesScratch = src === \"x16\" || src === \"x17\";");
  expect(storeSource).toContain("arm64.movImm(lines, addr, abs);");
  expect(storeSource).toContain("let storeReg = src;");
  expect(storeSource).toContain("lines.push(`str ${storeReg}, [${addr}]`);");
  expect(storeSource).not.toContain("const addr = nextTemp();");
  expect(storeSource).not.toContain("const offReg = nextTemp();");
  expect(storeSource).not.toContain("lines.push(`mov ${offReg}, #${abs}`);");
});

test("array push object literal preserva alvo do array em registrador estavel", () => {
  const { dir, entry } = createTempEntry(`
import { console } from "native:console";

const entries: { a: number; b: number }[] = [];
entries.push({ a: 1, b: 2 });
if (entries.length !== 1) throw new Error("bad array length");
if ((entries[0] as { a: number; b: number }).a !== 1) throw new Error("bad object value");
console.log("ARRAY_PUSH_OBJECT_LITERAL_DONE");
`);
  try {
    const out = join(dir, "array-push-object");
    const compileResult = compileInProcess(entry, out);
    expect(compileResult.status).toBe(0);
    const runResult = spawnSync(out, [], { encoding: "utf8" });
    expect(runResult.status ?? -1).toBe(0);
    expect(`${runResult.stdout ?? ""}${runResult.stderr ?? ""}`).toContain(
      "ARRAY_PUSH_OBJECT_LITERAL_DONE",
    );

    const arm64Result = compileToAssembly(
      {
        entry,
        output: join(dir, "array-push-object-arm64"),
        arch: "arm64",
        optLevel: "O0",
        artifactMode: "shared",
        platform: "android",
        format: "elf",
      },
      COMPILER_TEST_SESSION,
    );
    expect(arm64Result.success).toBe(true);
    expect(arm64Result.assembly).toContain(".L_arr_push_");
    // The array stays in x20 across the growth, in a register that the allocation keeps.
    expect(arm64Result.assembly).toMatch(/ldr x21, \[x20, #24\]\n\s*ldr x\d+, \[x20, #32\]/);
    expect(arm64Result.assembly).toMatch(/mov x0, x20\n\s*bl ntsc_array_grow\n[\s\S]{0,120}\.L_arr_push_\d+_fast:\n\s*ldr x\d+, \[x20, #40\]/);
    expect(arm64Result.assembly).not.toContain("ldr x21, [sp], #16\n  ldr x21, [x21, #24]");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:array push preserva receiver quando valor é method call", () => {
  const { dir, entry } = createTempEntry(`
import { console } from "native:console";

const unsubs: Array<() => void> = [];

const dep = {
  subscribe(listener: () => void, priority: number): () => void {
    priority;
    return () => listener();
  },
};

let observed = 0;
const listener = () => {
  observed += 1;
};

unsubs.push(dep.subscribe(listener, 1));

if (unsubs.length !== 1) throw new Error("push length failed");
(unsubs[0] as () => void)();
if (observed !== 1) throw new Error("pushed callback failed");

console.log("ARRAY_PUSH_METHOD_CALL_DONE");
`);
  try {
    const out = join(dir, "array-push-method-call");
    const compileResult = compileInProcess(entry, out);
    expect(compileResult.status).toBe(0);
    const runResult = spawnSync(out, [], { encoding: "utf8" });
    expect(runResult.status ?? -1).toBe(0);
    expect(`${runResult.stdout ?? ""}${runResult.stderr ?? ""}`).toContain(
      "ARRAY_PUSH_METHOD_CALL_DONE",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("cli aceita --platform separado e inline", () => {
  const { dir, entry } = createTempEntry("export const value = 1;");
  try {
    const splitAndroid = compileWithCli(
      entry,
      join(dir, "split-android"),
      ["--artifact=shared", "--platform", "android", "--format=elf"],
      { link: false },
    );
    expect(splitAndroid.status).toBe(0);

    const inlineAndroid = compileWithCli(
      entry,
      join(dir, "inline-android"),
      ["--artifact=shared", "--platform=android", "--format=elf"],
      { link: false },
    );
    expect(inlineAndroid.status).toBe(0);

    const splitDarwin = compileWithCli(
      entry,
      join(dir, "split-darwin"),
      ["--artifact=shared", "--platform", "darwin", "--format=macho"],
      { link: false },
    );
    expect(splitDarwin.status).toBe(0);

    const inlineDarwin = compileWithCli(
      entry,
      join(dir, "inline-darwin"),
      ["--artifact=shared", "--platform=darwin", "--format=macho"],
      { link: false },
    );
    expect(inlineDarwin.status).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("contratos numericos core estao documentados e na matriz", () => {
  const matrixSource = readFileSync(resolve(ROOT, "feature-matrix.json"), "utf8");
  const featureMatrixSource = readFileSync(
    resolve(ROOT, "documentation/reference/FEATURE_MATRIX.md"),
    "utf8",
  );
  for (const featureId of [
    "number_arithmetic_fractional_runtime",
    "number_to_int32_heap_double_runtime",
    "number_to_uint32_heap_double_runtime",
    "number_bitwise_metamorphic_contract",
    "native_ffi_i32_heap_double_contract",
  ]) {
    expect(matrixSource).toContain(`"id": "${featureId}"`);
    expect(featureMatrixSource).toContain(`\`${featureId}\``);
  }

  const abiSymbols = readFileSync(
    resolve(ROOT, "documentation/reference/ABI_SYMBOLS.md"),
    "utf8",
  );
  expect(abiSymbols).toContain("ntsc_value_to_i32_runtime");
  expect(abiSymbols).toContain("ntsc_value_to_u32_runtime");
  expect(abiSymbols).toContain("normalize_int");
  expect(abiSymbols).toContain("nao substitui conversao geral `ToInt32`");

  const valueAbi = readFileSync(
    resolve(ROOT, "documentation/reference/VALUE_ABI.md"),
    "utf8",
  );
  expect(valueAbi).toContain("int`: inteiro imediato");
  expect(valueAbi).toContain("6 = Number");
  expect(valueAbi).toContain("aritmética/comparação JS de `number`");
  expect(valueAbi).toContain("Coerções ToInt32/ToUint32");

  const knownIssues = readFileSync(
    resolve(ROOT, "documentation/reference/KNOWN_ISSUES.md"),
    "utf8",
  );
  expect(knownIssues).toContain("ToInt32`/`ToUint32` de heap-double fracionário está suportado");
  expect(knownIssues).toContain("Aritmética/comparação JS de `number` preserva `HeapKind.Number`");
  expect(knownIssues).toContain("`f64` completo, lib `Math` ampla e bordas ECMAScript não cobertas por fixture continuam fora do contrato");
});

test("skill evidence-gated-contract-architecture existe e referencia contratos numericos", () => {
  const skillRoot = resolve(
    ROOT,
    "documentation/skills/evidence-gated-contract-architecture",
  );
  const skillSource = readFileSync(resolve(skillRoot, "SKILL.md"), "utf8");
  const scientificSource = readFileSync(
    resolve(skillRoot, "references/scientific-foundations.md"),
    "utf8",
  );
  const seamSource = readFileSync(
    resolve(skillRoot, "references/contract-seam-method.md"),
    "utf8",
  );
  const numericSource = readFileSync(
    resolve(skillRoot, "references/ts-native-core-numeric-contracts.md"),
    "utf8",
  );

  expect(skillSource).toContain("Evidence-Gated Contract Architecture");
  expect(skillSource).toContain("primeiro estagio divergente");
  expect(skillSource).toContain("contrato de custo");
  expect(scientificSource).toContain("Parnas");
  expect(scientificSource).toContain("Design by Contract");
  expect(scientificSource).toContain("Metamorphic Testing");
  expect(scientificSource).toContain("fitness functions");
  expect(seamSource).toContain("first divergent stage");
  expect(seamSource).toContain("fitness function");
  expect(numericSource).toContain("ToInt32");
  expect(numericSource).toContain("ToUint32");
  expect(numericSource).toContain("normalize_int");

  const agents = readFileSync(resolve(ROOT, "AGENTS.md"), "utf8");
  expect(agents).toContain("documentation/skills/evidence-gated-contract-architecture/SKILL.md");
  const guardrails = readFileSync(
    resolve(ROOT, "documentation/governance/AI_GUARDRAILS.md"),
    "utf8",
  );
  expect(guardrails).toContain("Evidence-Gated Contract Architecture");
});

test("native:ffi i32 de retorno normaliza sinal antes de boxar", () => {
  const { dir, entry } = createTempEntry(`
    import { foreign, type i32 } from "native:ffi";
    const getI32 = foreign.lib("c").fn<() => i32>("ntsc_ffi_probe_return_i32");

    export function triggerReturn(): i32 {
      return getI32();
    }
  `);
  try {
    const output = join(dir, "out");
    const result = compileWithCli(entry, output, [
      "--artifact=shared",
      "--platform=android",
    ]);
    expect(result.status).toBe(0);
    const asmPath = `${output}.s`;
    if (existsSync(asmPath)) {
      const asm = readFileSync(asmPath, "utf8");
      expect(asm).toContain("bl ntsc_ffi_probe_return_i32");
      expect(asm).toContain("sxtw x0, w0");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("descoberta de rotas: routes/ e a convencao, app/ continua valendo, routes/ vence o empate", () => {
  const dir = mkdtempSync(join(tmpdir(), "ntsc-route-dir-"));
  try {
    // (1) routes/ ao lado do entry
    mkdirSync(join(dir, "routes"), { recursive: true });
    writeFileSync(join(dir, "routes", "index.tsx"), "export default function A(): unknown { return null; }\n", "utf8");
    writeFileSync(join(dir, "routes", "method.tsx"), "export default function B(): unknown { return null; }\n", "utf8");
    writeFileSync(join(dir, "main.tsx"), "export {};\n", "utf8");

    const routesDir = locateRouterAppDirFromSeed(join(dir, "main.tsx"));
    expect(routesDir).toBe(resolve(dir, "routes"));

    const discovered = collectRouterRouteFiles({ routeDir: routesDir as string });
    const paths = discovered.routes.map((route) => route.routePath).sort();
    expect(paths).toEqual(["/", "/method"]);

    // (2) app/ sozinho continua sendo reconhecido (exemplos antigos)
    const legacy = mkdtempSync(join(tmpdir(), "ntsc-route-legacy-"));
    try {
      mkdirSync(join(legacy, "app"), { recursive: true });
      writeFileSync(join(legacy, "app", "index.tsx"), "export default function A(): unknown { return null; }\n", "utf8");
      writeFileSync(join(legacy, "entry.tsx"), "export {};\n", "utf8");
      expect(locateRouterAppDirFromSeed(join(legacy, "entry.tsx"))).toBe(resolve(legacy, "app"));
    } finally {
      rmSync(legacy, { recursive: true, force: true });
    }

    // (3) com os dois lado a lado, routes/ vence — assim um projeto migra sem
    // quebrar o outro, e a preferencia e explicita em vez de acidental.
    mkdirSync(join(dir, "app"), { recursive: true });
    writeFileSync(join(dir, "app", "index.tsx"), "export default function C(): unknown { return null; }\n", "utf8");
    expect(locateRouterAppDirFromSeed(join(dir, "main.tsx"))).toBe(resolve(dir, "routes"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// O cache do check-compiler tem que ENXERGAR o repo inteiro.
//
// A lista de arquivos que compoe o hash de estado vinha de um `git ls-files` por
// spawnSync com o `maxBuffer` PADRAO de 1 MiB. A listagem deste repo passa disso,
// e o spawnSync TRUNCA em silencio: a lista chegava cortada em ordem alfabetica,
// sem UM arquivo sequer de `packages/` nem de `scripts/`. O hash entao nao mudava
// ao editar o compilador ou o framework, e o cache servia binario velho — gate
// verde sobre codigo que nao existe mais, e gate vermelho depois da correcao ja
// feita. Custou horas de diagnostico de falha fantasma.
//
// O gate compara com a listagem completa em vez de procurar um caminho fixo: uma
// truncagem nova aparece como diferenca de contagem, seja onde for que o corte
// caia.
test("check-compiler cache: a listagem de estado do repo nao e truncada", () => {
  const root = ROOT;
  const full = spawnSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
  });
  expect(full.error).toBeUndefined();
  expect(full.status).toBe(0);
  const tracked = `${full.stdout ?? ""}`
    .split("\0")
    .map((file) => file.trim())
    .filter((file) => file.length > 0);
  const trackedRelevant = tracked.filter(
    (file) => file.startsWith("packages/") || file.startsWith("scripts/"),
  );
  expect(trackedRelevant.length).toBeGreaterThan(0);

  const listed = new Set(listCacheRelevantFiles(root));
  const missing = trackedRelevant.filter((file) => !listed.has(file));
  expect(missing).toEqual([]);
});

test("virtual modules: o módulo vem do pacote que o projeto usa, e só para quem o usa", () => {
  const app = resolve(ROOT, "examples/ts-native-ui-example/ui.tsx");
  const javaRoot = resolve(ROOT, "packages/ts-native-ui-android/host");
  const modulesOf = (entryPath: string, platform: string) => {
    const loaded = loadVirtualModules({
      context: { entryPath, compilerOptions: {}, projectRoot: dirname(entryPath), artifactMode: "shared", platform, env: { NTUI_ANDROID_JAVA_ROOT: javaRoot } },
    });
    expect(loaded.errors).toEqual([]);
    return loaded.modules;
  };
  const android = modulesOf(app, "android"), darwin = modulesOf(app, "darwin");
  expect(android.length).toBeGreaterThan(0);
  expect(darwin.length).toBeGreaterThan(0);
  expect(darwin.map((each) => each.source)).not.toEqual(android.map((each) => each.source));
  const plain = createTempEntry("export const value = 1;");
  try {
    expect(modulesOf(plain.entry, "android")).toEqual([]);
  } finally {
    rmSync(plain.dir, { recursive: true, force: true });
  }
});

test("virtual modules: jni integration usa flag generica, nao spec de UI", () => {
  const jniSource = readFileSync(
    resolve(ROOT, "packages/ts-native-compiler/src/pipeline/jni.ts"),
    "utf8",
  );
  expect(jniSource).toContain("hasSyntheticJniHost: boolean");
  expect(jniSource).not.toContain("AndroidWebHostSpec");
  expect(jniSource).not.toContain("android-web-host");

  const indexSource = readFileSync(
    resolve(ROOT, "packages/ts-native-compiler/src/index.ts"),
    "utf8",
  );
  expect(indexSource).not.toContain("maybeCreateAndroidWebAppBridge");
  expect(indexSource).not.toContain("maybeCreateAndroidWebHost");
  expect(indexSource).not.toContain("maybeCreateMacosWebAppBridge");
  expect(indexSource).toContain("loadVirtualModules");
});

test("lib.*.d.ts do TypeScript é parseado uma vez e compartilhado entre os Program e as compilações", () => {
  // Cada módulo de runtime de feature cria um ts.Program; sem o cache cada um reparseava
  // os mesmos lib.*.d.ts (66 Programs, 4.225 parses no test-http-outgoing-finish).
  const entry = resolve(ROOT, "fixtures/checks/native-buffer/buffer_basic.ts");
  const arch = process.arch === "arm64" ? "arm64" : "x86_64";
  const before = libSourceFileCacheStats();
  const first = compileToAssembly({ entry, arch }, COMPILER_TEST_SESSION);
  expect(first.success).toBe(true);
  const afterFirst = libSourceFileCacheStats();
  // Parse da lib não escala com o número de Programs: cada arquivo no máximo uma vez.
  expect(afterFirst.misses - before.misses).toBeLessThan(afterFirst.hits - before.hits);
  const second = compileToAssembly({ entry, arch }, COMPILER_TEST_SESSION);
  const afterSecond = libSourceFileCacheStats();
  expect(afterSecond.misses).toBe(afterFirst.misses);
  expect(afterSecond.hits).toBeGreaterThan(afterFirst.hits);
  // Reaproveitar o SourceFile (com o bind) não muda a saída.
  expect(second.assembly).toBe(first.assembly);
});

test("o ponto fixo dos runtimes de feature cria cada Program uma vez, não um por iteração", () => {
  // Contador do PRÓPRIO typescript que o compilador carrega (packages/ts-native-compiler), não o da raiz.
  const compilerTs = createRequire(resolve(ROOT, "packages/ts-native-compiler/src/index.ts"))("typescript");
  const tsPerformance = compilerTs.performance;
  tsPerformance.enable();
  try {
    const before = tsPerformance.getCount("beforeProgram");
    const result = compileToAssembly(
      { entry: resolve(ROOT, "fixtures/checks/native-buffer/buffer_basic.ts"), arch: process.arch === "arm64" ? "arm64" : "x86_64" },
      COMPILER_TEST_SESSION,
    );
    expect(result.success).toBe(true);
    // Recriando por iteração eram 26 Programs; reaproveitando, 9 (o do programa + um por runtime).
    expect(tsPerformance.getCount("beforeProgram") - before).toBeLessThan(18);
  } finally {
    tsPerformance.disable();
  }
});
