#!/usr/bin/env bun
import { readFileSync } from "fs";
import { resolve } from "path";
import { spawnSync } from "child_process";

interface OptimizerBaseline {
  version: number;
  benchmark: {
    expectedChecksum: number;
    maxRatioVsBun: number;
    maxRatioEpsilon: number;
  };
  runtimeMinimalPerformanceNow: {
    maxAsmLines: number;
    maxBinarySize: number;
  };
}

interface OptimizerPerfSummary {
  ok: boolean;
  failures: string[];
  checksum: number | null;
  wallMs: {
    medianBun: number | null;
    medianO2: number | null;
    ratio: number | null;
  };
  runtimeMinimal: {
    asmLines: number | null;
    binarySize: number | null;
    hasForbiddenPerfHelpers: boolean | null;
  };
  structural: {
    optimizedLoopDetected: boolean;
    noPerfTickInLoop: boolean;
    noPromotedSlotAccessInLoop: boolean;
    escapeScalarReplacementOk: boolean;
    shapeScalarReplacementOk: boolean;
  };
}

const ROOT = resolve(import.meta.dir, "../..");
const BASELINE_PATH = resolve(ROOT, "scripts/compiler/optimizer-baseline.json");
const SUMMARY_PREFIX = "__NTSC_OPTIMIZER_PERF_SUMMARY__=";

function loadBaseline(): OptimizerBaseline {
  const raw = readFileSync(BASELINE_PATH, "utf8");
  return JSON.parse(raw) as OptimizerBaseline;
}

function runPerfScript(): { status: number; output: string } {
  const proc = spawnSync("bun", ["run", "scripts/compiler/check-optimizer-perf.ts", "--json"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  return {
    status: proc.status ?? -1,
    output: `${proc.stdout ?? ""}${proc.stderr ?? ""}`,
  };
}

function parseSummary(output: string): OptimizerPerfSummary | null {
  const markerLine = output
    .split("\n")
    .find((line) => line.startsWith(SUMMARY_PREFIX));
  if (!markerLine) return null;
  const json = markerLine.slice(SUMMARY_PREFIX.length);
  return JSON.parse(json) as OptimizerPerfSummary;
}

function main(): void {
  const baseline = loadBaseline();
  const perf = runPerfScript();
  const summary = parseSummary(perf.output);

  if (!summary) {
    console.error("[check-optimizer-baseline] falha ao obter sumário JSON do check-optimizer-perf");
    console.error(perf.output.trim());
    process.exit(1);
  }

  const failures: string[] = [];
  if (!summary.ok) {
    failures.push(...summary.failures.map((f) => `perf::${f}`));
  }
  if (summary.checksum !== baseline.benchmark.expectedChecksum) {
    failures.push(
      `checksum: esperado ${baseline.benchmark.expectedChecksum}, recebido ${String(summary.checksum)}`,
    );
  }
  if (summary.wallMs.ratio == null) {
    failures.push("ratio: métrica ausente");
  } else {
    const maxRatio = baseline.benchmark.maxRatioVsBun + baseline.benchmark.maxRatioEpsilon;
    if (summary.wallMs.ratio > maxRatio) {
      failures.push(
        `ratio: ${summary.wallMs.ratio.toFixed(3)}x > ${baseline.benchmark.maxRatioVsBun.toFixed(3)}x (+eps ${baseline.benchmark.maxRatioEpsilon.toFixed(3)})`,
      );
    }
  }
  if (
    summary.runtimeMinimal.asmLines == null ||
    summary.runtimeMinimal.asmLines > baseline.runtimeMinimalPerformanceNow.maxAsmLines
  ) {
    failures.push(
      `runtimeMinimal.asmLines: esperado <= ${baseline.runtimeMinimalPerformanceNow.maxAsmLines}, recebido ${String(summary.runtimeMinimal.asmLines)}`,
    );
  }
  if (
    summary.runtimeMinimal.binarySize == null ||
    summary.runtimeMinimal.binarySize > baseline.runtimeMinimalPerformanceNow.maxBinarySize
  ) {
    failures.push(
      `runtimeMinimal.binarySize: esperado <= ${baseline.runtimeMinimalPerformanceNow.maxBinarySize}, recebido ${String(summary.runtimeMinimal.binarySize)}`,
    );
  }
  if (summary.runtimeMinimal.hasForbiddenPerfHelpers) {
    failures.push("runtimeMinimal.forbiddenPerfHelpers: helpers proibidos detectados");
  }
  if (!summary.structural.optimizedLoopDetected) {
    failures.push("structural.optimizedLoopDetected: loop otimizado não detectado");
  }
  if (!summary.structural.noPerfTickInLoop) {
    failures.push("structural.noPerfTickInLoop: tick detectado no hot loop");
  }
  if (!summary.structural.noPromotedSlotAccessInLoop) {
    failures.push("structural.noPromotedSlotAccessInLoop: acesso a slot promovido detectado");
  }
  if (!summary.structural.escapeScalarReplacementOk) {
    failures.push("structural.escapeScalarReplacementOk: scalar replacement inválido");
  }
  if (!summary.structural.shapeScalarReplacementOk) {
    failures.push("structural.shapeScalarReplacementOk: scalar replacement inválido");
  }

  if (failures.length > 0) {
    console.error(`[check-optimizer-baseline] ${failures.length} divergência(s) da baseline:`);
    for (const f of failures) {
      console.error(`- ${f}`);
    }
    process.exit(1);
  }

  console.log(
    `[check-optimizer-baseline] OK: checksum=${summary.checksum} ratio=${summary.wallMs.ratio?.toFixed(2)}x asm=${summary.runtimeMinimal.asmLines} bin=${summary.runtimeMinimal.binarySize}`,
  );
}

main();
