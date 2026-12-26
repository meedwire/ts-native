import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileToAssembly } from "../../index.ts";

const architectures: ("arm64" | "x86_64")[] = ["arm64", "x86_64"];
for (const arch of architectures) {
  test.skipIf(process.platform !== "darwin")(`${arch} fallback property reads preserve surrounding operand Values`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-property-operands-"));
    try {
      const entry = resolve("fixtures/checks/classes/class_property_operand_liveness.ts");
      const nodeEntry = join(directory, "node.ts");
      writeFileSync(nodeEntry, readFileSync(entry, "utf8").replace('import { console } from "native:console";', 'import console from "node:console";'));
      const baseline = spawnSync("node", [nodeEntry], { encoding: "utf8", timeout: 10000 });
      expect(baseline.status, baseline.stdout + baseline.stderr).toBe(0);
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const body = (name: string): string => {
        const start = result.assembly.indexOf(`_${name}:`);
        const end = result.assembly.indexOf(".globl ", start + 1);
        return result.assembly.slice(start, end);
      };
      expect(body("sum").match(/\b(?:bl|call)\s+_ntsc_get_property_at\b/g)).toHaveLength(1);
      expect(body("indexed").match(/\b(?:bl|call)\s+_ntsc_get_index\b/g)).toHaveLength(1);
      expect(body("known")).not.toMatch(/\b(?:bl|call)\s+_ntsc_get_property/);
      expect(body("sum")).not.toMatch(/\b(?:bl|call)\s+_ntsc_alloc_(?:heap|raw)\b/);
      const assembly = join(directory, "operands.s");
      const executable = join(directory, "operands");
      writeFileSync(assembly, result.assembly);
      const linked = spawnSync("clang", ["-arch", arch, assembly, "-o", executable], { encoding: "utf8", timeout: 30000 });
      expect(linked.status, linked.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 10000 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe("PROPERTY_OPERAND_LIVENESS_PASS");
      expect(run.stdout.trim()).toBe(baseline.stdout.trim());
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }, 120000);
}
