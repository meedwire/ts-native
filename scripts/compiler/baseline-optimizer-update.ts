#!/usr/bin/env bun
import { readFileSync, writeFileSync } from "fs";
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
    forbiddenPerfHelperPattern: string;
  };
  structuralAsserts: {
    optimizedLoopStartLabel: string;
    optimizedLoopEndLabel: string;
    forbiddenInOptimizedLoop: string[];
    maxMallocCallsForScalarReplacement: number;
  };
  snapshot: {
    updatedAt: string;
    medians: {
      bunWallMs: number;
      o2WallMs: number;
      ratio: number;
      bunPerfMs: number;
      o2PerfMs: number;
    };
  };
}

interface OptimizerPerfSummary {
  ok: boolean;
  wallMs: {
    medianBun: number | null;
    medianO2: number | null;
    ratio: number | null;
  };
  perfNowMs: {
    medianBun: number | null;
    medianO2: number | null;
  };
}

const ROOT = resolve(import.meta.dir, "../..");
const BASELINE_PATH = resolve(ROOT, "scripts/compiler/optimizer-baseline.json");
const SUMMARY_PREFIX = "__NTSC_OPTIMIZER_PERF_SUMMARY__=";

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
  const rawBaseline = readFileSync(BASELINE_PATH, "utf8");
  const baseline = JSON.parse(rawBaseline) as OptimizerBaseline;
  const perf = runPerfScript();
  const summary = parseSummary(perf.output);

  if (!summary) {
    console.error("[baseline-optimizer-update] não foi possível ler o sumário JSON de performance");
    console.error(perf.output.trim());
    process.exit(1);
  }
  if (perf.status !== 0 || !summary.ok) {
    console.error(
      "[baseline-optimizer-update] check-optimizer-perf falhou; baseline não foi atualizada",
    );
    console.error(perf.output.trim());
    process.exit(1);
  }
  if (
    summary.wallMs.medianBun == null ||
    summary.wallMs.medianO2 == null ||
    summary.wallMs.ratio == null ||
    summary.perfNowMs.medianBun == null ||
    summary.perfNowMs.medianO2 == null
  ) {
    console.error("[baseline-optimizer-update] métricas incompletas; baseline não foi atualizada");
    process.exit(1);
  }

  baseline.snapshot = {
    updatedAt: new Date().toISOString(),
    medians: {
      bunWallMs: Number(summary.wallMs.medianBun.toFixed(2)),
      o2WallMs: Number(summary.wallMs.medianO2.toFixed(2)),
      ratio: Number(summary.wallMs.ratio.toFixed(3)),
      bunPerfMs: Number(summary.perfNowMs.medianBun.toFixed(2)),
      o2PerfMs: Number(summary.perfNowMs.medianO2.toFixed(2)),
    },
  };

  writeFileSync(BASELINE_PATH, `${JSON.stringify(baseline, null, 2)}\n`, "utf8");
  console.log("[baseline-optimizer-update] snapshot de baseline atualizada com sucesso");
  console.log(
    `[baseline-optimizer-update] wall bun=${baseline.snapshot.medians.bunWallMs}ms o2=${baseline.snapshot.medians.o2WallMs}ms ratio=${baseline.snapshot.medians.ratio}x`,
  );
}

main();
