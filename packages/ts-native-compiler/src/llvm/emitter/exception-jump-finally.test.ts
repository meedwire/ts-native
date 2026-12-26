/** Native nonlocal break/continue through catch-finally and contained-loop parity.
 * See `./README.md` for maintenance contracts and parity rules. */
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";

const entry = resolve(import.meta.dir, "../../../../../fixtures/checks/language/try_catch_jump_finally.ts");

for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} runs finally when break or continue leaves a catch`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-catch-jump-finally-"));
    try {
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const assembly = join(directory, "catch-jump-finally.s");
      const executable = join(directory, "catch-jump-finally");
      writeFileSync(assembly, result.assembly);
      const linked = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", assembly, "-o", executable], { encoding: "utf8" });
      expect(linked.status, linked.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 30000 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe(
        "BREAK_CLEANUP=1\nCONTINUE_CLEANUP=2\nNESTED_ORDER=12\nCONTAINED_CLEANUP=1\nTRY_CATCH_JUMP_FINALLY_PASS",
      );
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }, 120000);
}
