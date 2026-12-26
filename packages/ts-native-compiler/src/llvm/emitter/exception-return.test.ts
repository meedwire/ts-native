/**
 * Exception-return parity regression.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";

const entry = resolve(import.meta.dir, "../../../../../fixtures/checks/language/object_return_five_fields.ts");

for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} preserves a return value while leaving try/catch`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-exception-return-"));
    try {
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const assembly = join(directory, "exception-return.s");
      const executable = join(directory, "exception-return");
      writeFileSync(assembly, result.assembly);
      const linked = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", assembly, "-o", executable], { encoding: "utf8" });
      expect(linked.status, linked.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 30000 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe("FIVE_PARAMETERS_PASS\nFIVE_LOCALS_PASS");
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }, 120000);
}
