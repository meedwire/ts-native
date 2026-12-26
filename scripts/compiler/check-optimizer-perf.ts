#!/usr/bin/env bun
import { readFileSync, rmSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { spawnSync } from "child_process";
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

interface OptimizerBaseline {
  version: number;
  benchmark: {
    iterations: number;
    runs: number;
    warmupRuns: number;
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
  failures: string[];
  checksum: number | null;
  benchmark: {
    iterations: number;
    runs: number;
    warmupRuns: number;
  };
  wallMs: {
    bunSamples: number[];
    o2Samples: number[];
    medianBun: number | null;
    medianO2: number | null;
    ratio: number | null;
  };
  perfNowMs: {
    bunSamples: number[];
    o2Samples: number[];
    medianBun: number | null;
    medianO2: number | null;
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
const HOT_KERNEL_FIXTURE = resolve(
  ROOT,
  "fixtures/checks/optimizer/optimizer_hot_numeric_kernel.ts",
);
const MIN_PERF_FIXTURE = resolve(
  ROOT,
  "fixtures/checks/runtime-core/runtime_minimal_performance_now.ts",
);
const ESCAPE_FIXTURE = resolve(
  ROOT,
  "fixtures/checks/runtime-core/escape_local_object.ts",
);
const SHAPE_FIXTURE = resolve(
  ROOT,
  "fixtures/checks/runtime-core/shape_object_access.ts",
);
const SUMMARY_PREFIX = "__NTSC_OPTIMIZER_PERF_SUMMARY__=";
const OUTPUT_JSON = process.argv.includes("--json");

function loadBaseline(): OptimizerBaseline {
  const raw = readFileSync(BASELINE_PATH, "utf8");
  return JSON.parse(raw) as OptimizerBaseline;
}

function run(command: string, args: string[]): { status: number; output: string } {
  const proc = spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
  });
  return {
    status: proc.status ?? -1,
    output: `${proc.stdout ?? ""}${proc.stderr ?? ""}`,
  };
}

function runTimed(command: string, args: string[]): {
  status: number;
  output: string;
  wallMs: number;
} {
  const start = process.hrtime.bigint();
  const res = run(command, args);
  const end = process.hrtime.bigint();
  return {
    status: res.status,
    output: res.output,
    wallMs: Number(end - start) / 1_000_000,
  };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function stripAnsi(output: string): string {
  return output.replace(/\x1b\[[0-9;]*m/g, "");
}

function extractChecksum(output: string): number {
  const plain = stripAnsi(output);
  const m = plain.match(/CHECKSUM\s+(-?\d+)/);
  if (!m) {
    throw new Error(`saída sem marcador CHECKSUM: ${plain.trim()}`);
  }
  return Number(m[1]);
}

function extractPerfMs(output: string): number {
  const plain = stripAnsi(output);
  const m = plain.match(/Execution time:\s+(-?\d+(?:\.\d+)?)\s+milliseconds/);
  if (!m) {
    throw new Error(`saída sem marcador de tempo: ${plain.trim()}`);
  }
  return Number(m[1]);
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

function extractFunctionAsm(asm: string, symbol: string): string | null {
  const globalLabel = `.globl ${symbol}`;
  const start = asm.indexOf(globalLabel);
  if (start < 0) return null;
  const nextGlobal = asm.indexOf(".globl ", start + globalLabel.length);
  return nextGlobal >= 0 ? asm.slice(start, nextGlobal) : asm.slice(start);
}

function compileFixture(
  entry: string,
  outBase: string,
  optLevel: "O0" | "O1" | "O2",
): { ok: boolean; detail?: string } {
  const res = run("bun", ["run", "cli.ts", "compile", entry, "-o", outBase, `-${optLevel}`]);
  if (res.status !== 0) {
    return {
      ok: false,
      detail: `falha ao compilar fixture ${entry} (${optLevel}):\n${res.output}`,
    };
  }
  return { ok: true };
}

function runCompilerBench(binary: string): {
  ok: boolean;
  perfMs?: number;
  checksum?: number;
  wallMs?: number;
  detail?: string;
} {
  const res = runTimed(binary, []);
  if (res.status !== 0) {
    return { ok: false, detail: `falha ao executar benchmark (${binary}):\n${res.output}` };
  }
  try {
    return {
      ok: true,
      perfMs: extractPerfMs(res.output),
      checksum: extractChecksum(res.output),
      wallMs: res.wallMs,
    };
  } catch (err) {
    return { ok: false, detail: (err as Error).message };
  }
}

function runBunBench(entry: string): {
  ok: boolean;
  perfMs?: number;
  checksum?: number;
  wallMs?: number;
  detail?: string;
} {
  const res = runTimed("bun", [entry]);
  if (res.status !== 0) {
    return { ok: false, detail: `falha ao executar benchmark bun (${entry}):\n${res.output}` };
  }
  try {
    return {
      ok: true,
      perfMs: extractPerfMs(res.output),
      checksum: extractChecksum(res.output),
      wallMs: res.wallMs,
    };
  } catch (err) {
    return { ok: false, detail: (err as Error).message };
  }
}

function pushFailure(failures: string[], detail: string): void {
  failures.push(detail.trim());
}

function main(): void {
  const baseline = loadBaseline();
  const summary: OptimizerPerfSummary = {
    ok: false,
    failures: [],
    checksum: null,
    benchmark: {
      iterations: baseline.benchmark.iterations,
      runs: baseline.benchmark.runs,
      warmupRuns: baseline.benchmark.warmupRuns,
    },
    wallMs: {
      bunSamples: [],
      o2Samples: [],
      medianBun: null,
      medianO2: null,
      ratio: null,
    },
    perfNowMs: {
      bunSamples: [],
      o2Samples: [],
      medianBun: null,
      medianO2: null,
    },
    runtimeMinimal: {
      asmLines: null,
      binarySize: null,
      hasForbiddenPerfHelpers: null,
    },
    structural: {
      optimizedLoopDetected: false,
      noPerfTickInLoop: false,
      noPromotedSlotAccessInLoop: false,
      escapeScalarReplacementOk: false,
      shapeScalarReplacementOk: false,
    },
  };

  const dir = scratchFolder("ntsc-optimizer-perf");
  try {
    const bunEntry = join(dir, "optimizer_perf.bun.ts");
    writeFileSync(
      bunEntry,
      `
const ITERATIONS = ${baseline.benchmark.iterations};
const start = performance.now();
let state = 0x12345678;
let checksum = 0;
for (let i = 0; i < ITERATIONS; i++) {
  state = (state * 1664525 + 1013904223) | 0;
  checksum = (checksum + (state & 1023)) | 0;
  if ((i & 8191) === 0) {
    checksum = (checksum ^ (state >>> 3)) | 0;
  }
}
const end = performance.now();
console.log("CHECKSUM", checksum);
console.log(\`Execution time: \${end - start} milliseconds\`);
`,
      "utf8",
    );

    const outO2 = join(dir, "bench_o2");
    const compileBenchRes = compileFixture(HOT_KERNEL_FIXTURE, outO2, "O2");
    if (!compileBenchRes.ok) {
      pushFailure(summary.failures, compileBenchRes.detail ?? "falha ao compilar benchmark");
    } else {
      const asm = readFileSync(`${outO2}.s`, "utf8");
      const lines = asm.split("\n");
      const loopStart = lines.findIndex((line) =>
        line.includes(baseline.structuralAsserts.optimizedLoopStartLabel)
      );
      const loopEnd = lines.findIndex(
        (line, idx) =>
          idx > loopStart && line.includes(baseline.structuralAsserts.optimizedLoopEndLabel),
      );

      summary.structural.optimizedLoopDetected = loopStart >= 0 && loopEnd > loopStart;
      if (!summary.structural.optimizedLoopDetected) {
        pushFailure(summary.failures, "assembly sem labels esperados de numericForKernel");
      } else {
        const loopBody = lines.slice(loopStart, loopEnd).join("\n");
        summary.structural.noPerfTickInLoop = !loopBody.includes(
          baseline.structuralAsserts.forbiddenInOptimizedLoop[0] ?? "__ntsc_performance_tick",
        );
        summary.structural.noPromotedSlotAccessInLoop = !/_var_state_|_var_checksum_|_var_i_/.test(
          loopBody,
        );

        if (!summary.structural.noPerfTickInLoop) {
          pushFailure(
            summary.failures,
            "loop otimizado contém tick de performance no corpo (observer inativo)",
          );
        }
        if (!summary.structural.noPromotedSlotAccessInLoop) {
          pushFailure(
            summary.failures,
            "loop otimizado contém load/store de slots promovidos por iteração",
          );
        }
      }
    }

    const minPerfOut = join(dir, "runtime_minimal_performance_now");
    const compileMinPerfRes = compileFixture(MIN_PERF_FIXTURE, minPerfOut, "O0");
    if (!compileMinPerfRes.ok) {
      pushFailure(summary.failures, compileMinPerfRes.detail ?? "falha ao compilar runtime mínimo");
    } else {
      const minPerfAsm = readFileSync(`${minPerfOut}.s`, "utf8");
      const minPerfBinSize = readFileSync(minPerfOut).byteLength;
      const asmLines = minPerfAsm.split("\n").length;
      const forbiddenPerfHelpersRe = new RegExp(
        baseline.runtimeMinimalPerformanceNow.forbiddenPerfHelperPattern,
        "g",
      );
      const forbiddenHelpers = minPerfAsm.match(forbiddenPerfHelpersRe);

      summary.runtimeMinimal.asmLines = asmLines;
      summary.runtimeMinimal.binarySize = minPerfBinSize;
      summary.runtimeMinimal.hasForbiddenPerfHelpers = (forbiddenHelpers?.length ?? 0) > 0;

      if (asmLines > baseline.runtimeMinimalPerformanceNow.maxAsmLines) {
        pushFailure(
          summary.failures,
          `runtime mínimo de performance excede linhas de assembly: ${asmLines} > ${baseline.runtimeMinimalPerformanceNow.maxAsmLines}`,
        );
      }
      if (minPerfBinSize > baseline.runtimeMinimalPerformanceNow.maxBinarySize) {
        pushFailure(
          summary.failures,
          `runtime mínimo de performance excede tamanho de binário: ${minPerfBinSize} > ${baseline.runtimeMinimalPerformanceNow.maxBinarySize}`,
        );
      }
      if (summary.runtimeMinimal.hasForbiddenPerfHelpers) {
        pushFailure(
          summary.failures,
          `runtime mínimo de performance ainda arrasta helpers não usados: ${forbiddenHelpers?.[0] ?? "n/a"}`,
        );
      }
    }

    const escapeOut = join(dir, "escape_local_object");
    const compileEscapeRes = compileFixture(ESCAPE_FIXTURE, escapeOut, "O2");
    if (!compileEscapeRes.ok) {
      pushFailure(summary.failures, compileEscapeRes.detail ?? "falha ao compilar escape fixture");
    } else {
      const escapeRun = run(escapeOut, []);
      if (escapeRun.status !== 0 || !stripAnsi(escapeRun.output).includes("ESCAPE_LOCAL_OBJECT 42")) {
        pushFailure(
          summary.failures,
          `escape_local_object sem semântica esperada:\nstatus=${escapeRun.status}\n${escapeRun.output}`,
        );
      } else {
        const escapeAsm = readFileSync(`${escapeOut}.s`, "utf8");
        const escapeFnAsm = extractFunctionAsm(escapeAsm, "__ntsc_fn_sumLocalObject");
        if (!escapeFnAsm) {
          pushFailure(summary.failures, "escape_local_object: símbolo __ntsc_fn_sumLocalObject ausente no assembly");
          summary.structural.escapeScalarReplacementOk = false;
        } else {
          const mallocCount =
            countOccurrences(escapeFnAsm, "bl _malloc") +
            countOccurrences(escapeFnAsm, "callq _malloc");
          summary.structural.escapeScalarReplacementOk =
            mallocCount <= baseline.structuralAsserts.maxMallocCallsForScalarReplacement;
          if (!summary.structural.escapeScalarReplacementOk) {
            pushFailure(
              summary.failures,
              `escape_local_object: número inesperado de mallocs no assembly (${mallocCount}); esperado <= ${baseline.structuralAsserts.maxMallocCallsForScalarReplacement}`,
            );
          }
        }
      }
    }

    const shapeOut = join(dir, "shape_object_access");
    const compileShapeRes = compileFixture(SHAPE_FIXTURE, shapeOut, "O2");
    if (!compileShapeRes.ok) {
      pushFailure(summary.failures, compileShapeRes.detail ?? "falha ao compilar shape fixture");
    } else {
      const shapeRun = run(shapeOut, []);
      if (shapeRun.status !== 0 || !stripAnsi(shapeRun.output).includes("SHAPE_OBJECT_ACCESS 40")) {
        pushFailure(
          summary.failures,
          `shape_object_access sem semântica esperada:\nstatus=${shapeRun.status}\n${shapeRun.output}`,
        );
      } else {
        const shapeAsm = readFileSync(`${shapeOut}.s`, "utf8");
        const shapeFnAsm = extractFunctionAsm(shapeAsm, "__ntsc_fn_sumPoint");
        if (!shapeFnAsm) {
          pushFailure(summary.failures, "shape_object_access: símbolo __ntsc_fn_sumPoint ausente no assembly");
          summary.structural.shapeScalarReplacementOk = false;
        } else {
          const mallocCount =
            countOccurrences(shapeFnAsm, "bl _malloc") +
            countOccurrences(shapeFnAsm, "callq _malloc");
          summary.structural.shapeScalarReplacementOk =
            mallocCount <= baseline.structuralAsserts.maxMallocCallsForScalarReplacement;
          if (!summary.structural.shapeScalarReplacementOk) {
            pushFailure(
              summary.failures,
              `shape_object_access: número inesperado de mallocs no assembly (${mallocCount}); esperado <= ${baseline.structuralAsserts.maxMallocCallsForScalarReplacement}`,
            );
          }
        }
      }
    }

    for (let i = 0; i < baseline.benchmark.warmupRuns + baseline.benchmark.runs; i++) {
      const bunRun = runBunBench(bunEntry);
      const o2Run = runCompilerBench(outO2);
      if (!bunRun.ok) {
        pushFailure(summary.failures, bunRun.detail ?? `falha ao executar bun benchmark (amostra ${i})`);
        continue;
      }
      if (!o2Run.ok) {
        pushFailure(summary.failures, o2Run.detail ?? `falha ao executar O2 benchmark (amostra ${i})`);
        continue;
      }
      if (bunRun.checksum !== baseline.benchmark.expectedChecksum) {
        pushFailure(
          summary.failures,
          `checksum do bun divergente da baseline na amostra ${i}: ${bunRun.checksum} != ${baseline.benchmark.expectedChecksum}`,
        );
      }
      if (o2Run.checksum !== baseline.benchmark.expectedChecksum) {
        pushFailure(
          summary.failures,
          `checksum sem paridade na amostra ${i}: O2=${o2Run.checksum} baseline=${baseline.benchmark.expectedChecksum}`,
        );
      }
      if (i < baseline.benchmark.warmupRuns) {
        continue;
      }
      summary.wallMs.bunSamples.push(bunRun.wallMs!);
      summary.wallMs.o2Samples.push(o2Run.wallMs!);
      summary.perfNowMs.bunSamples.push(bunRun.perfMs!);
      summary.perfNowMs.o2Samples.push(o2Run.perfMs!);
      summary.checksum = o2Run.checksum ?? null;
    }

    summary.wallMs.medianBun = median(summary.wallMs.bunSamples);
    summary.wallMs.medianO2 = median(summary.wallMs.o2Samples);
    summary.perfNowMs.medianBun = median(summary.perfNowMs.bunSamples);
    summary.perfNowMs.medianO2 = median(summary.perfNowMs.o2Samples);
    summary.wallMs.ratio =
      summary.wallMs.medianBun == null || summary.wallMs.medianBun <= 0 || summary.wallMs.medianO2 == null
        ? null
        : summary.wallMs.medianO2 / summary.wallMs.medianBun;

    if (
      summary.wallMs.ratio == null ||
      !(summary.wallMs.ratio <= baseline.benchmark.maxRatioVsBun + baseline.benchmark.maxRatioEpsilon)
    ) {
      pushFailure(
        summary.failures,
        `[check-optimizer-perf] FALHA: razão O2/Bun ${
          summary.wallMs.ratio == null ? "n/a" : `${summary.wallMs.ratio.toFixed(2)}x`
        } > ${baseline.benchmark.maxRatioVsBun.toFixed(2)}x`,
      );
    }
  } catch (err) {
    pushFailure(summary.failures, `[fatal] ${(err as Error).message}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  summary.ok = summary.failures.length === 0;

  console.log(
    `[check-optimizer-perf] Bun wall samples: ${summary.wallMs.bunSamples.map((v) => v.toFixed(2)).join(", ")}`,
  );
  console.log(
    `[check-optimizer-perf] O2 wall samples: ${summary.wallMs.o2Samples.map((v) => v.toFixed(2)).join(", ")}`,
  );
  console.log(
    `[check-optimizer-perf] Bun perf.now samples: ${summary.perfNowMs.bunSamples.join(", ")}`,
  );
  console.log(
    `[check-optimizer-perf] O2 perf.now samples: ${summary.perfNowMs.o2Samples.join(", ")}`,
  );
  console.log(
    `[check-optimizer-perf] mediana wall Bun=${summary.wallMs.medianBun?.toFixed(2) ?? "n/a"}ms, O2=${summary.wallMs.medianO2?.toFixed(2) ?? "n/a"}ms, razão=${summary.wallMs.ratio?.toFixed(2) ?? "n/a"}x`,
  );
  console.log(`[check-optimizer-perf] checksum paritário esperado: ${baseline.benchmark.expectedChecksum}`);
  console.log(
    `[check-optimizer-perf] warmup descartado: ${baseline.benchmark.warmupRuns} amostra(s)`,
  );
  if (summary.runtimeMinimal.asmLines != null && summary.runtimeMinimal.binarySize != null) {
    console.log(
      `[check-optimizer-perf] runtime mínimo performance.now: asm<=${baseline.runtimeMinimalPerformanceNow.maxAsmLines}, bin<=${baseline.runtimeMinimalPerformanceNow.maxBinarySize} (asm=${summary.runtimeMinimal.asmLines}, bin=${summary.runtimeMinimal.binarySize})`,
    );
  }
  console.log(
    `[check-optimizer-perf] scalar replacement estrutural: escape=${summary.structural.escapeScalarReplacementOk} shape=${summary.structural.shapeScalarReplacementOk}`,
  );

  if (OUTPUT_JSON) {
    console.log(`${SUMMARY_PREFIX}${JSON.stringify(summary)}`);
  }

  if (!summary.ok) {
    for (const failure of summary.failures) {
      console.error(`[check-optimizer-perf] ${failure}`);
    }
    process.exit(1);
  }

  console.log("[check-optimizer-perf] SUCESSO: paridade de checksum e meta de razão atingidas");
}

main();
