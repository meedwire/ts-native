import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileToAssembly } from "../index.ts";

const entry = resolve("fixtures/checks/classes/constructor_overload_native.ts");
for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} constructor overload signatures emit one implementation`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-constructor-overload-"));
    try {
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      // User functions are namespaced (`__ntsc_fn_<name>`) in the assembly.
      const symbols = [...result.assembly.matchAll(/^[ \t]*__ntsc_fn___class_ctor_OverloadedBox_\d+:$/gm)];
      expect(symbols).toHaveLength(1);
      const assembly = join(directory, "overload.s");
      const executable = join(directory, "overload");
      writeFileSync(assembly, result.assembly);
      const linked = spawnSync("clang", ["-arch", arch, assembly, "-o", executable],
        { encoding: "utf8", timeout: 30000 });
      expect(linked.status, linked.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable],
        { encoding: "utf8", timeout: 10000 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe("CONSTRUCTOR_OVERLOAD_PASS");
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }, 120000);
}
