import { readFileSync, rmSync } from "fs";
import { basename, resolve } from "path";
import { spawnSync } from "child_process";
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

interface ProcessResult {
  ok: boolean;
  command: string;
  status: number;
  output: string;
}

const ROOT = resolve(import.meta.dir, "../..");
const BASIC_FIXTURE = resolve(
  ROOT,
  "fixtures/checks/native-performance/native_performance_basic.ts",
);
const MEASURE_FIXTURE = resolve(
  ROOT,
  "fixtures/checks/native-performance/native_performance_measure_smoke.ts",
);
const MIN_FIXTURE = resolve(
  ROOT,
  "fixtures/checks/runtime-core/runtime_minimal_performance_now.ts",
);
const WORKDIR = scratchFolder("ntsc-perf-precision");
const APPROX_TOLERANCE_MS = 10_000;
const FORBIDDEN_MINIMAL_HELPERS = [
  "__ntsc_perf_mark",
  "__ntsc_perf_measure",
  "__ntsc_perf_observe",
  "__ntsc_perf_entry",
  "__ntsc_perf_clear",
] as const;

function runCommand(command: string, args: string[]): ProcessResult {
  const proc = spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
  });
  const status = proc.status ?? -1;
  const output = `${proc.stdout ?? ""}${proc.stderr ?? ""}`;
  return {
    ok: status === 0,
    command: `${command} ${args.join(" ")}`.trim(),
    status,
    output,
  };
}

function pushFailure(failures: string[], title: string, res?: ProcessResult): void {
  failures.push(title);
  if (res) {
    failures.push(`Comando: ${res.command}`);
    failures.push(`Status: ${res.status}`);
    if (res.output.trim().length > 0) failures.push(res.output.trim());
  }
}

function parseTaggedNumber(output: string, tag: string): number | null {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = output.match(
    new RegExp(`${escaped}\\s+(-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?)`, "i"),
  );
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

function checkObservablePrecision(failures: string[]): void {
  const outBase = resolve(WORKDIR, "native_performance_basic");
  const compileRes = runCommand("bun", [
    "run",
    "cli.ts",
    "compile",
    BASIC_FIXTURE,
    "-o",
    outBase,
  ]);
  if (!compileRes.ok) {
    pushFailure(
      failures,
      "Falha no compile da fixture de precisão observável (native_performance_basic.ts)",
      compileRes,
    );
    return;
  }

  const hostBefore = Date.now();
  const runRes = runCommand(outBase, []);
  const hostAfter = Date.now();
  if (!runRes.ok) {
    pushFailure(
      failures,
      "Falha na execução da fixture de precisão observável (native_performance_basic.ts)",
      runRes,
    );
    return;
  }

  if (!runRes.output.includes("PERF_BASIC_DONE")) {
    failures.push("precision::observable: saída sem marcador PERF_BASIC_DONE");
    return;
  }
  if (!runRes.output.includes("PERF_BASIC_MONOTONIC true")) {
    failures.push("precision::observable: monotonicidade observável ausente");
  }
  if (!runRes.output.includes("PERF_BASIC_SUBMS true")) {
    failures.push("precision::observable: precisão sub-ms observável ausente");
  }
  if (!runRes.output.includes("PERF_BASIC_ENTRY_LAST measure")) {
    failures.push("precision::observable: getEntries não expôs entry final do tipo measure");
  }

  const diff = parseTaggedNumber(runRes.output, "PERF_BASIC_DIFF");
  const timeOrigin = parseTaggedNumber(runRes.output, "PERF_BASIC_TIME_ORIGIN");
  const approx = parseTaggedNumber(runRes.output, "PERF_BASIC_APPROX");
  if (diff == null) {
    failures.push("precision::observable: PERF_BASIC_DIFF não parseável");
  }
  if (timeOrigin == null) {
    failures.push("precision::observable: PERF_BASIC_TIME_ORIGIN não parseável");
  }
  if (approx == null) {
    failures.push("precision::observable: PERF_BASIC_APPROX não parseável");
  }
  if (approx != null) {
    const min = hostBefore - APPROX_TOLERANCE_MS;
    const max = hostAfter + APPROX_TOLERANCE_MS;
    if (approx < min || approx > max) {
      failures.push(
        `precision::observable: PERF_BASIC_APPROX fora da janela esperada (${approx} vs [${min}, ${max}])`,
      );
    }
  }
}

function checkMeasureSmoke(failures: string[]): void {
  const outBase = resolve(WORKDIR, "native_performance_measure_smoke");
  const compileRes = runCommand("bun", [
    "run",
    "cli.ts",
    "compile",
    MEASURE_FIXTURE,
    "-o",
    outBase,
  ]);
  if (!compileRes.ok) {
    pushFailure(
      failures,
      "Falha no compile do smoke de measure/getEntries de native:performance",
      compileRes,
    );
    return;
  }

  const runRes = runCommand(outBase, []);
  if (!runRes.ok) {
    pushFailure(
      failures,
      "Falha na execução do smoke de measure/getEntries de native:performance",
      runRes,
    );
    return;
  }

  if (!runRes.output.includes("PERF_MEASURE_SMOKE_DONE")) {
    failures.push("precision::measure: saída sem marcador PERF_MEASURE_SMOKE_DONE");
  }
  if (!runRes.output.includes("PERF_MEASURE_SMOKE_LAST measure")) {
    failures.push("precision::measure: entry final não foi measure");
  }
  const count = parseTaggedNumber(runRes.output, "PERF_MEASURE_SMOKE_COUNT");
  if (count == null || count < 2) {
    failures.push(
      `precision::measure: PERF_MEASURE_SMOKE_COUNT inválido (${count == null ? "null" : count})`,
    );
  }
  const duration = parseTaggedNumber(runRes.output, "PERF_MEASURE_SMOKE_DURATION");
  if (duration == null || duration < 0) {
    failures.push(
      `precision::measure: PERF_MEASURE_SMOKE_DURATION inválido (${duration == null ? "null" : duration})`,
    );
  }
}

function checkMinimalAsm(failures: string[]): void {
  const outBase = resolve(WORKDIR, "runtime_minimal_performance_now");
  const compileRes = runCommand("bun", [
    "run",
    "cli.ts",
    "compile",
    MIN_FIXTURE,
    "-o",
    outBase,
  ]);
  if (!compileRes.ok) {
    pushFailure(
      failures,
      "Falha no compile da fixture mínima de performance.now()",
      compileRes,
    );
    return;
  }

  const asm = readFileSync(`${outBase}.s`, "utf8");
  if (!asm.includes("clock_gettime_nsec_np")) {
    failures.push("precision::asm: assembly mínimo não contém clock_gettime_nsec_np");
  }
  if (asm.includes("gettimeofday")) {
    failures.push("precision::asm: assembly mínimo reintroduziu gettimeofday");
  }
  for (const forbidden of FORBIDDEN_MINIMAL_HELPERS) {
    if (asm.includes(forbidden)) {
      failures.push(`precision::asm: assembly mínimo contém helper proibido ${forbidden}`);
    }
  }
}

function main(): void {
  const failures: string[] = [];
  try {
    console.log("[check-performance-precision] Validando precisão observável...");
    checkObservablePrecision(failures);
    console.log("[check-performance-precision] Validando smoke de measure/getEntries...");
    checkMeasureSmoke(failures);
    console.log("[check-performance-precision] Validando assembly mínimo...");
    checkMinimalAsm(failures);
  } finally {
    rmSync(WORKDIR, { recursive: true, force: true });
  }

  if (failures.length > 0) {
    console.error(
      `\n[check-performance-precision] FALHAS (${basename(WORKDIR)}):`,
    );
    for (const failure of failures) {
      console.error(`- ${failure}`);
    }
    process.exit(1);
  }

  console.log("[check-performance-precision] SUCESSO");
}

main();
