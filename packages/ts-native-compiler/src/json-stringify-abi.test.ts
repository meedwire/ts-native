import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileToAssembly } from "./index.ts";

for (const arch of ["x86_64", "arm64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} JSON key arrays preserve allocation results across saved temporary restores`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-json-keys-"));
    try {
      const result = compileToAssembly({ entry: resolve(import.meta.dir, "../../../fixtures/checks/native-json/native_json_object_keys_allocation.ts"), arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const assembly = join(directory, "probe.s");
      const executable = join(directory, "probe");
      writeFileSync(assembly, result.assembly!);
      const link = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", assembly, "-o", executable], { encoding: "utf8" });
      expect(link.status, link.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 30000 });
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout.trim().split("\n").map(line => JSON.parse(line))).toEqual([
        {}, { ok: true, value: 42 }, { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 },
      ]);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }, 120000);
}
