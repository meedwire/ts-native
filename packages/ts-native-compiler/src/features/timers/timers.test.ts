import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { expect, test } from "bun:test";
import { compileToAssembly } from "../../index.ts";

test("timers feature contract scaffold", () => {
  const contractPath = resolve(import.meta.dir, "feature.contract.json");
  const contract = JSON.parse(readFileSync(contractPath, "utf8")) as {
    id: string;
    slug: string;
    registrySymbol: string;
  };
  expect(contract.id).toBe("native:timers");
  expect(contract.slug).toBe("timers");
  expect(contract.registrySymbol).toBe("nativeTimersFeature");
});

test("native:timers requires explicit imports; a global says which", () => {
  const dir = mkdtempSync(join(tmpdir(), "ntsc-timers-global-"));
  try {
    const entry = join(dir, "entry.ts");
    writeFileSync(entry, "setTimeout(() => {}, 0);\n", "utf8");
    const result = compileToAssembly({ entry });
    expect(result.success).toBe(false);
    expect(result.diagnostics.map((diag) => diag.formatted).join("\n")).toContain(
      "`setTimeout` exige import explícito de native:timers",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native:timers emits TimerThread runtime symbols and avoids host timer APIs", () => {
  const entry = resolve(
    import.meta.dir,
    "../../../../../fixtures/checks/native-timers/native_timers_timer_thread_compile.ts",
  );
  const result = compileToAssembly({ entry });
  expect(result.success).toBe(true);
  expect(result.assembly).toContain("ntsc_timer_reserve_runtime");
  expect(result.assembly).toContain("ntsc_timer_arm_runtime");
  expect(result.assembly).not.toContain("uv_run");
  expect(result.assembly).not.toContain("CFRunLoopTimer");
  expect(result.assembly).not.toContain("dispatch_source_timer");
});

// The timer thread and the waiter of a host are not the thread of the program: a value made there would go to a heap that thread is
// allocating from and collecting. Everything they reach works on machine words (`ntsc_host_entered` adds one to an atomic counter).
for (const arch of ["arm64", "x86_64"] as const) for (const optLevel of ["O0", "O2"] as const) {
  test(`the timer thread never touches the heap (${arch}, ${optLevel})`, () => {
    const entry = resolve(import.meta.dir, "../../../../../fixtures/checks/native-timers/native_timers_timer_thread_compile.ts");
    const result = compileToAssembly({ entry, arch, optLevel });
    expect(result.success).toBe(true);
    // One entry per function: a global name or the body of a TS function, up to the next one.
    const calls = new Map<string, string[]>();
    let current: string[] = [];
    for (const line of (result.assembly ?? "").split("\n")) {
      const label = /^\s*(_\w+|\.?L_fn_body_\d+):/.exec(line);
      if (label !== null) calls.set(label[1]!, current = []);
      const call = /^\s*(?:bl|callq?|b|jmp)\s+(_\w+|\.?L_fn_body_\d+)/.exec(line);
      if (call !== null) current.push(call[1]!);
    }
    const seen = new Set(["_ntsc_timer_thread_main", "_ntsc_timer_wait_ready_host", "_ntsc_timer_shutdown_waiters"]);
    const outside = new Set<string>();
    for (const name of seen) {
      const inside = calls.get(name);
      if (inside === undefined) outside.add(name);
      else for (const callee of inside) seen.add(callee);
      if (/^_ntsc_(?!timer_)/.test(name)) outside.add(name);
    }
    expect([...outside].filter((name) => !/^_(pthread|clock|mmap|munmap|mem|ntsc_host_entered$)/.test(name))).toEqual([]);
    expect(seen.size).toBeGreaterThan(12);
  });
}
