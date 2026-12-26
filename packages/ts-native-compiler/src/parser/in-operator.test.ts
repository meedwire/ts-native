import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileToAssembly } from "../index.ts";

const entry = resolve("fixtures/checks/language/in_operator_basic.ts");
for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} in checks object and array presence`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-in-operator-"));
    try {
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const assembly = join(directory, "in.s");
      const executable = join(directory, "in");
      writeFileSync(assembly, result.assembly);
      const linked = spawnSync("clang", ["-arch", arch, assembly, "-o", executable],
        { encoding: "utf8", timeout: 30000 });
      expect(linked.status, linked.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable],
        { encoding: "utf8", timeout: 10000 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe("IN_OPERATOR_PASS");
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }, 120000);
}

test("in rejects a statically primitive right operand", () => {
  const invalid = compileToAssembly({
    entry: resolve("fixtures/checks/language/in_operator_invalid_typed.ts"),
    arch: "arm64",
    platform: "darwin",
    format: "macho",
  });
  expect(invalid.success).toBe(false);
  expect(JSON.stringify(invalid.diagnostics)).toContain("TS2322");
});
