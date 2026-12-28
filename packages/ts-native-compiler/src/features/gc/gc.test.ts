import { mkdtempSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { spawnSync } from "child_process";
import { expect, test } from "bun:test";
import { dlopen, FFIType } from "bun:ffi";
import { compileToAssembly } from "../../index.ts";
import {
  NTSC_ALLOC_CHUNK_BYTES,
  NTSC_AUTO_GC_FRAME_CHURN_BYTES,
  NTSC_AUTO_GC_FRAME_INTERVAL_BYTES,
  NTSC_AUTO_GC_STARTUP_INTERVAL_BYTES,
  NTSC_AUTO_GC_STARTUP_LIVE_BYTES,
  NTSC_GC_CHUNK_FREELIST_CAP,
} from "../../runtime/gc/constants.ts";

function runSharedGcProbe(fixture: string, resultSymbol: string): number {
  return withSharedGcProbe(fixture, { [resultSymbol]: { args: [], returns: FFIType.i32 } }, (symbols) => symbols[resultSymbol]!());
}

type ProbeSymbols = Record<string, { args: FFIType[]; returns: FFIType }>;
function withSharedGcProbe<Result>(fixture: string, wanted: ProbeSymbols, use: (symbols: Record<string, (...args: number[]) => number>) => Result): Result {
  const root = resolve(import.meta.dir, "../../../../..");
  const dir = mkdtempSync(join(tmpdir(), "ntsc-gc-probe-"));
  const dylib = join(dir, "probe.dylib");
  try {
    const compiled = spawnSync(
      "bun",
      [
        "run",
        "cli.ts",
        "compile",
        fixture,
        "-o",
        dylib,
        "--artifact=shared",
        "--platform=darwin",
        "--format=macho",
      ],
      { cwd: root, encoding: "utf8" },
    );
    expect(compiled.status, `${compiled.stdout}\n${compiled.stderr}`).toBe(0);
    const probe = dlopen(dylib, {
      main: { args: [], returns: FFIType.i32 },
      ...wanted,
    });
    try {
      // Darwin shared artifacts do not install an ELF-style init-array entry;
      // the host invokes main once to run module initializers.
      probe.symbols.main();
      return use(probe.symbols);
    } finally {
      probe.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.skipIf(process.platform !== "darwin")("what a module variable held first is collected after it changes", () => {
  expect(runSharedGcProbe("fixtures/checks/native-gc/gc_module_first_value.ts", "gc_module_first_value_result")).toBe(0);
}, 120000);

test("gc feature contract scaffold", () => {
  const contractPath = resolve(import.meta.dir, "feature.contract.json");
  const contract = JSON.parse(readFileSync(contractPath, "utf8")) as {
    id: string;
    slug: string;
    registrySymbol: string;
  };
  expect(contract.id).toBe("native:gc");
  expect(contract.slug).toBe("gc");
  expect(contract.registrySymbol).toBe("nativeGcFeature");
});

test("self-hosted kernel pacing constants match the frozen GC contract", () => {
  const kernel = readFileSync(
    resolve(import.meta.dir, "../../runtime/gc/kernel.ts"),
    "utf8",
  );
  const expected = [
    ["CHUNK_BYTES", NTSC_ALLOC_CHUNK_BYTES],
    ["AUTO_GC_STARTUP_LIVE_BYTES", NTSC_AUTO_GC_STARTUP_LIVE_BYTES],
    ["AUTO_GC_STARTUP_INTERVAL_BYTES", NTSC_AUTO_GC_STARTUP_INTERVAL_BYTES],
    ["AUTO_GC_FRAME_CHURN_BYTES", NTSC_AUTO_GC_FRAME_CHURN_BYTES],
    ["AUTO_GC_FRAME_INTERVAL_BYTES", NTSC_AUTO_GC_FRAME_INTERVAL_BYTES],
    ["CHUNK_FREELIST_CAP", NTSC_GC_CHUNK_FREELIST_CAP],
  ] as const;
  for (const [name, value] of expected) {
    expect(kernel).toContain(`const ${name} = ${value};`);
  }
});

// Windows reaches the collector by a function in C for each name: one that is missing is only seen when a program is linked for it.
test("what the runtime of gained keys asks of the collector exists on Windows", () => {
  const source = (path: string): string => readFileSync(resolve(import.meta.dir, path), "utf8");
  const asked = [...source("../objects/runtime/expando.ts").matchAll(/"(ntsc_gc_\w+)"/g)].map((one) => one[1]);
  expect(asked).toEqual(["ntsc_gc_expando_take"]);
  expect(source("../../runtime/windows/ntsc_runtime.windows.c")).toContain("GC_FORWARD0(ntsc_gc_expando_take)");
});

test("shared darwin build weaves the self-hosted TS GC kernel symbols", () => {
  const entry = resolve(
    import.meta.dir,
    "../../../../../fixtures/checks/native-gc/gc_alloc_churn.ts",
  );
  const result = compileToAssembly({
    entry,
    artifactMode: "shared",
    platform: "darwin",
  });
  expect(result.success).toBe(true);
  // The kernel is the ONLY GC (D6): its allocator/collector entry points must be
  // DEFINED in the generated assembly, not imported from a C runtime.
  expect(result.assembly).toContain("ntsc_gc_alloc_heap_impl");
  expect(result.assembly).toContain("ntsc_gc_collect");
  expect(result.assembly.includes("_ntsc_gc_sweep_chunks:")).toBe(true);
  expect(result.assembly).toContain("ntsc_is_heap_payload");
});

test("shared Android ARMv7 emits one GC clock shim and phase telemetry export", () => {
  const entry = resolve(
    import.meta.dir,
    "../../../../../fixtures/checks/native-gc/gc_alloc_churn.ts",
  );
  const result = compileToAssembly({
    entry,
    artifactMode: "shared",
    platform: "android",
    arch: "armv7",
    format: "elf",
  });
  expect(result.success).toBe(true);
  expect(result.assembly).toContain("ntsc_gc_telemetry");
  expect(result.assembly).toContain("ntsc_gc_set_cooperative");
  expect(result.assembly).toContain("ntsc_gc_request");
  expect(result.assembly).toContain("ntsc_gc_pending");
  expect(result.assembly).toContain("ntsc_gc_phase");
  expect(result.assembly).toContain("ntsc_gc_auto_threshold_bytes");
  expect(result.assembly).toContain("ntsc_gc_step");
  expect(result.assembly).toContain("ntsc_gc_register_root_range_raw");
  expect(result.assembly).toContain("ntsc_gc_unregister_root_range_raw");
  expect(result.assembly.match(/^\s*ntsc_gc_clock_gettime:/gm)?.length ?? 0).toBe(1);
  expect(
    result.assembly.match(/^\s*__ntsc_ffi_ntsc_gc_clock_gettime:/gm)?.length ?? 0,
  ).toBe(1);
});

test("shared GC collection records non-zero phase work and preserves survivors", () => {
  if (process.platform !== "darwin") return;
  expect(
    runSharedGcProbe(
      "fixtures/checks/native-gc/gc_shared_telemetry.ts",
      "ntsc_gc_shared_telemetry_probe_result",
    ),
  ).toBe(127);
}, 30_000);

test("shared GC keeps keys added after creation (expando values and key strings) alive", () => {
  if (process.platform !== "darwin") return;
  expect(
    runSharedGcProbe(
      "fixtures/checks/native-gc/gc_shared_expando_survives.ts",
      "ntsc_gc_shared_expando_survives_probe_result",
    ),
  ).toBe(15);
}, 60_000);

test("shared expando keys already seen allocate nothing on the TS heap (1000 objects x 50 keys)", () => {
  if (process.platform !== "darwin") return;
  expect(
    runSharedGcProbe(
      "fixtures/checks/native-gc/gc_shared_expando_cost.ts",
      "ntsc_gc_shared_expando_cost_probe_result",
    ),
  ).toBe(7);
}, 60_000);

test("allocator auto-GC path persists fixed no-parameter telemetry", () => {
  if (process.platform !== "darwin") return;
  expect(
    runSharedGcProbe(
      "fixtures/checks/native-gc/gc_shared_auto_telemetry.ts",
      "ntsc_gc_shared_auto_telemetry_probe_result",
    ),
  ).toBe(63);
}, 30_000);

test("cooperative GC slices post-mark work and protects allocations between steps", () => {
  if (process.platform !== "darwin") return;
  expect(
    runSharedGcProbe(
      "fixtures/checks/native-gc/gc_shared_cooperative.ts",
      "ntsc_gc_shared_cooperative_probe_result",
    ),
  ).toBe(255);
}, 30_000);

test("cooperative allocator threshold requests without marking mid-allocation", () => {
  if (process.platform !== "darwin") return;
  expect(
    runSharedGcProbe(
      "fixtures/checks/native-gc/gc_shared_cooperative_auto.ts",
      "ntsc_gc_shared_cooperative_auto_probe_result",
    ),
  ).toBe(255);
}, 30_000);

test.skipIf(process.platform !== "darwin")("a mark goes in pieces while nothing else runs, and starts again when the program was entered", () => {
  const none = { args: [], returns: FFIType.i32 };
  withSharedGcProbe("fixtures/checks/native-gc/gc_shared_still_mark.ts", {
    still_begin: none, still_step: { args: [FFIType.i32], returns: FFIType.i32 }, still_marked: none, still_dead: none, still_touch: none, still_check: none,
  }, (probe) => {
    const run = (name: string, ...args: number[]): number => probe[name]!(...args);
    expect(run("still_begin")).toBe(1);
    // The chain is 200000 deep and takes many pieces: no call reads it whole, nor one object inside the other.
    let marks = 0, status = 1;
    const marked: number[] = [];
    for (; marks < 40; marks += 1) status = run("still_step", 8192);
    marked.push(run("still_marked"));
    expect(marked[0]).toBeGreaterThan(5000);
    expect(marked[0]).toBeLessThan(150000);
    expect(run("still_touch")).toBe(1);
    // What was read counts for nothing now.
    status = run("still_step", 8192);
    expect(run("still_marked")).toBeLessThan(5000);
    // still_marked was a way in too: from here on only the pieces run.
    let steps = 0;
    while (status === 1 && steps < 5000) { status = run("still_step", 8192); steps += 1; }
    expect(status).toBe(2);
    expect(steps).toBeGreaterThan(200);
    expect(run("still_dead")).toBeGreaterThan(4000);
    expect(run("still_check")).toBe(0);
  });
}, 120_000);

test("trim gives empty chunks back and keeps what is alive", () => {
  if (process.platform !== "darwin") return;
  expect(runSharedGcProbe("fixtures/checks/native-gc/gc_shared_trim.ts", "ntsc_gc_shared_trim_probe_result")).toBe(15);
}, 30_000);

test("cooperative GC preserves explicit root ranges and post-mark allocations", () => {
  if (process.platform !== "darwin") return;
  expect(
    runSharedGcProbe(
      "fixtures/checks/native-gc/gc_shared_cooperative_root_range.ts",
      "ntsc_gc_shared_cooperative_root_range_probe_result",
    ),
  ).toBe(63);
}, 30_000);

test.skipIf(process.platform !== "darwin")("shared GC initializes before allocating feature globals", () => {
  expect(runSharedGcProbe("fixtures/checks/native-gc/gc_shared_feature_bootstrap.ts", "ntsc_gc_shared_feature_bootstrap_result")).toBe(0);
}, 120000);

test.skipIf(process.platform !== "darwin")("frame pacing respects the post-GC live set and bounds churn", () => {
  expect(
    runSharedGcProbe(
      "fixtures/checks/native-gc/gc_shared_frame_pacing.ts",
      "ntsc_gc_shared_frame_pacing_result",
    ),
  ).toBe(0);
}, 30_000);

test("mark scans a raw array backing once and retains both ends", () => {
  if (process.platform !== "darwin") return;
  expect(
    runSharedGcProbe(
      "fixtures/checks/native-gc/gc_shared_array_scan.ts",
      "ntsc_gc_shared_array_scan_probe_result",
    ),
  ).toBe(3);
}, 30_000);

test("step(1) charges fully live chunks without counting phantom rebuild headers", () => {
  if (process.platform !== "darwin") return;
  expect(
    runSharedGcProbe(
      "fixtures/checks/native-gc/gc_shared_rebuild_budget.ts",
      "ntsc_gc_shared_rebuild_budget_result",
    ),
  ).toBe(0);
}, 30_000);

test.skipIf(process.platform !== "darwin")("synchronous sweep preserves the next cooperative snapshot across fragmented chunks", () => {
  expect(
    runSharedGcProbe(
      "fixtures/checks/native-gc/gc_shared_sweep_transition.ts",
      "ntsc_gc_shared_sweep_transition_result",
    ),
  ).toBe(0);
}, 30_000);

test("page index disperses contiguous mappings with identical low page bits", () => {
  const kernel = readFileSync(resolve(import.meta.dir, "../../runtime/gc/kernel.ts"), "utf8");
  // Reproduce two disjoint mmap regions separated by one table period.
  // Count probes, not wall time. An identity mapping produces 4K-long chains.
  const multiplier = Number(kernel.match(/const PAGE_MULTIPLIER = (\d+);/)?.[1] ?? 1);
  const table = new Uint8Array(16384);
  const mask = table.length - 1;
  let longest = 0;
  for (const base of [65536, 65536 + table.length]) {
    for (let page = base; page < base + 4096; page++) {
      let slot = (page * multiplier) & mask;
      let probes = 1;
      while (table[slot] !== 0) {
        slot = (slot + 1) & mask;
        probes++;
      }
      table[slot] = 1;
      longest = Math.max(longest, probes);
    }
  }
  expect(longest).toBeLessThan(16);
  // Insert, backward-shift deletion (both lookups), lookup and both markers.
  expect(kernel.match(/\((?:page|probe_key) \* PAGE_MULTIPLIER\) & mask/g)).toHaveLength(6);
});

test("root ranges use one bulk scan instead of a call for each word", () => {
  const targets: ("arm64" | "armv7" | "x86_64")[] = ["arm64", "armv7", "x86_64"];
  for (const arch of targets) {
    const result = compileToAssembly({
      entry: resolve(import.meta.dir, "../../../../../fixtures/checks/native-gc/gc_alloc_churn.ts"),
      artifactMode: "shared",
      platform: "android",
      format: "elf",
      arch,
    });
    expect(result.success).toBe(true);
    const scanner = result.assembly.split("ntsc_gc_mark_range_with_mode:\n")[1]?.split("ntsc_gc_mark_range:")[0];
    if (!scanner) throw Error("Missing root scanner for " + arch);
    expect(scanner.includes("ntsc_gc_mark_value")).toBe(false);
    expect(scanner.includes("ntsc_gc_mark_slots")).toBe(true);
  }
}, 30_000);
