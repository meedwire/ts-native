/** Native catch/rethrow/finally parity, including callee throws and nested cleanup.
 * See `./README.md` for maintenance contracts and parity rules. */
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";

const entry = resolve(import.meta.dir, "../../../../../fixtures/checks/language/try_catch_rethrow_finally.ts");

for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} runs catch-finally before propagating a catch exception`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-catch-finally-"));
    try {
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const assembly = join(directory, "catch-finally.s");
      const executable = join(directory, "catch-finally");
      writeFileSync(assembly, result.assembly);
      const linked = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", assembly, "-o", executable], { encoding: "utf8" });
      expect(linked.status, linked.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 30000 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe("TRY_CATCH_RETHROW_FINALLY_PASS");
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }, 120000);
}
