#!/usr/bin/env bun
import { spawnSync } from "child_process";
import { existsSync, rmSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

interface CommandResult {
  status: number;
  output: string;
}

interface TimedCommandResult extends CommandResult {
  elapsedMs: number;
}

interface BenchmarkCase {
  name: string;
  command: string;
  args: string[];
}

interface BenchmarkSummary {
  name: string;
  minMs: number;
  medianMs: number;
  maxMs: number;
  samplesMs: number[];
}

const ROOT = resolve(import.meta.dir, "../..");
const DEFAULT_ENTRY = resolve(ROOT, "fixtures/checks/native-console/console-basic.ts");
const TSGO_PACKAGE = "@typescript/native-preview@beta";

function parsePositiveIntFlag(name: string, defaultValue: number): number {
  const prefix = `--${name}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  if (!match) return defaultValue;
  const value = Number(match.slice(prefix.length));
  if (Number.isInteger(value) && value > 0) return value;
  fail(`Invalid --${name} value: ${match.slice(prefix.length)}`);
}

function parseStringFlag(name: string, defaultValue: string): string {
  const prefix = `--${name}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : defaultValue;
}

function fail(message: string): never {
  console.error(`[benchmark-tsgo-preview] ERROR: ${message}`);
  process.exit(1);
}

function run(command: string, args: string[], cwd = ROOT): CommandResult {
  const proc = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
  });
  return {
    status: proc.status ?? -1,
    output: `${proc.stdout ?? ""}${proc.stderr ?? ""}`,
  };
}

function runTimed(command: string, args: string[]): TimedCommandResult {
  const start = process.hrtime.bigint();
  const result = run(command, args);
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1_000_000;
  return {
    ...result,
    elapsedMs,
  };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

function formatMs(value: number): string {
  return `${value.toFixed(1)}ms`;
}

function ensureTsgo(tempRoot: string): string {
  const envBin = process.env.TSGO_BIN;
  if (envBin && existsSync(envBin)) return envBin;

  const localBin = resolve(ROOT, "node_modules/.bin/tsgo");
  if (existsSync(localBin)) return localBin;

  writeFileSync(
    join(tempRoot, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  const install = run("npm", ["install", "--silent", TSGO_PACKAGE], tempRoot);
  if (install.status !== 0) {
    fail(`Unable to install ${TSGO_PACKAGE} in temp dir:\n${install.output.trim()}`);
  }

  const tempBin = join(tempRoot, "node_modules/.bin/tsgo");
  if (!existsSync(tempBin)) fail(`tsgo binary not found after installing ${TSGO_PACKAGE}`);
  return tempBin;
}

function createTsConfig(tempRoot: string, entry: string): string {
  const nativeConsoleShim = join(tempRoot, "native-console.d.ts");
  const tsconfigPath = join(tempRoot, "tsconfig.json");
  writeFileSync(
    nativeConsoleShim,
    [
      'declare module "native:console" {',
      "  export const console: {",
      "    log(value?: unknown, ...values: unknown[]): void;",
      "  };",
      "}",
      "",
    ].join("\n"),
  );
  writeFileSync(
    tsconfigPath,
    JSON.stringify(
      {
        compilerOptions: {
          target: "ESNext",
          module: "ESNext",
          moduleResolution: "Bundler",
          jsx: "preserve",
          lib: ["es2020"],
          types: [],
          noEmit: true,
          skipLibCheck: false,
        },
        files: [entry, nativeConsoleShim],
      },
      null,
      2,
    ),
  );
  return tsconfigPath;
}

function measureCase(
  benchmark: BenchmarkCase,
  runs: number,
  warmupRuns: number,
): BenchmarkSummary {
  for (let i = 0; i < warmupRuns; i++) {
    const warmup = run(benchmark.command, benchmark.args);
    if (warmup.status !== 0) {
      fail(`${benchmark.name} warmup failed:\n${warmup.output.trim()}`);
    }
  }

  const samplesMs: number[] = [];
  for (let i = 0; i < runs; i++) {
    const result = runTimed(benchmark.command, benchmark.args);
    if (result.status !== 0) {
      fail(`${benchmark.name} run ${i + 1} failed:\n${result.output.trim()}`);
    }
    samplesMs.push(result.elapsedMs);
  }

  return {
    name: benchmark.name,
    minMs: Math.min(...samplesMs),
    medianMs: median(samplesMs),
    maxMs: Math.max(...samplesMs),
    samplesMs,
  };
}

function printSummary(summaries: BenchmarkSummary[]): void {
  console.log("case                 median    min       max       samples");
  for (const summary of summaries) {
    const samples = summary.samplesMs.map(formatMs).join(", ");
    console.log(
      `${summary.name.padEnd(20)} ${formatMs(summary.medianMs).padStart(8)} ${formatMs(summary.minMs).padStart(8)} ${formatMs(summary.maxMs).padStart(8)} ${samples}`,
    );
  }
}

function main(): void {
  const runs = parsePositiveIntFlag("runs", 7);
  const warmupRuns = parsePositiveIntFlag("warmup", 1);
  const entry = resolve(ROOT, parseStringFlag("entry", DEFAULT_ENTRY));
  const keepTemp = process.argv.includes("--keep-temp");
  if (!existsSync(entry)) fail(`entry not found: ${entry}`);

  const tempRoot = scratchFolder("ntsc-tsgo-preview");
  try {
    const tsgoBin = ensureTsgo(tempRoot);
    const tsconfig = createTsConfig(tempRoot, entry);
    const outputBase = join(tempRoot, "out/console-basic");
    const tscBin = resolve(ROOT, "node_modules/.bin/tsc");
    if (!existsSync(tscBin)) fail(`tsc binary not found: ${tscBin}`);

    const tsgoVersion = run(tsgoBin, ["--version"]).output.trim();
    const tscVersion = run(tscBin, ["--version"]).output.trim();
    console.log(`[benchmark-tsgo-preview] entry: ${entry}`);
    console.log(`[benchmark-tsgo-preview] tsc: ${tscVersion}`);
    console.log(`[benchmark-tsgo-preview] tsgo: ${tsgoVersion}`);
    console.log(`[benchmark-tsgo-preview] runs=${runs} warmup=${warmupRuns}`);

    const benchmarks: BenchmarkCase[] = [
      {
        name: "tsc noEmit",
        command: tscBin,
        args: ["-p", tsconfig, "--pretty", "false"],
      },
      {
        name: "tsgo noEmit",
        command: tsgoBin,
        args: ["-p", tsconfig, "--pretty", "false"],
      },
      {
        name: "ntsc asm-only",
        command: "bun",
        args: [
          "run",
          "cli.ts",
          "compile",
          entry,
          "-o",
          outputBase,
          "--platform=linux",
          "--format=elf",
          "--no-link",
        ],
      },
    ];

    printSummary(benchmarks.map((benchmark) => measureCase(benchmark, runs, warmupRuns)));
    if (keepTemp) console.log(`[benchmark-tsgo-preview] temp: ${tempRoot}`);
  } finally {
    if (!keepTemp) rmSync(tempRoot, { recursive: true, force: true });
  }
}

main();
