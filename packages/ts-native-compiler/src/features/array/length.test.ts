import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileToAssembly } from "../../index.ts";

test("strict array indexing accepts only numeric keys and static builtin length", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-length-strict-"));
  try {
    const entry = join(directory, "entry.ts");
    for (const source of [
      'function invalid(items: number[], key: string): void { items[key] = 1; }',
      'function invalid(items: number[]): void { items["arbitrary"] = 1; }',
    ]) {
      writeFileSync(entry, source);
      const result = compileToAssembly({ entry, arch: "arm64", platform: "darwin", format: "macho" });
      expect(result.success).toBe(false);
      expect(result.diagnostics.some(diagnostic => diagnostic.message.includes("indexação de array exige chave numérica"))).toBe(true);
    }
    writeFileSync(entry, 'function valid(items: number[]): void { items["length"] = 0; items[0] = 1; }');
    const result = compileToAssembly({ entry, arch: "arm64", platform: "darwin", format: "macho" });
    expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

const architectures: ("arm64" | "x86_64")[] = ["arm64", "x86_64"];
for (const arch of architectures) {
  test.skipIf(process.platform !== "darwin")(`${arch} length validates, grows, clears and preserves aliases`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-length-run-"));
    try {
      const entry = resolve("fixtures/checks/classes/class_array_length.ts");
      const nodeEntry = join(directory, "node.ts");
      writeFileSync(nodeEntry, readFileSync(entry, "utf8").replace('import { console } from "native:console";', 'import console from "node:console";'));
      const baseline = spawnSync("node", [nodeEntry], { encoding: "utf8", timeout: 10000 });
      expect(baseline.status, baseline.stdout + baseline.stderr).toBe(0);
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const assembly = join(directory, "length.s");
      const executable = join(directory, "length");
      writeFileSync(assembly, result.assembly);
      const linked = spawnSync("clang", ["-arch", arch, assembly, "-o", executable], { encoding: "utf8", timeout: 30000 });
      expect(linked.status, linked.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 10000 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe("CLASS_ARRAY_LENGTH_PASS");
      expect(run.stdout.trim()).toBe(baseline.stdout.trim());
      const resizeStart = result.assembly.indexOf("_resize:");
      const resizeEnd = result.assembly.indexOf(".globl ", resizeStart + 1);
      const resize = result.assembly.slice(resizeStart, resizeEnd);
      expect(resize).not.toMatch(/\b(?:bl|call)\s+_ntsc_(?:get|set)_property\b/);
      // The room comes from who clears what the list has not filled.
      expect(resize).not.toMatch(/\b(?:bl|call)\s+_ntsc_alloc_raw\b/);
      expect(resize.match(/\b(?:bl|call)\s+_ntsc_array_grow\b/g)).toHaveLength(1);
      const integerPath = resize.match(/\.L_arr_length_\d+_integer:([\s\S]*?)\.L_arr_length_\d+_convert:/);
      expect(integerPath).not.toBeNull();
      expect(integerPath?.[1]).not.toMatch(/\b(?:bl|call)\s/);
      const fill = resize.match(/\.L_arr_length_\d+_fill_loop:([\s\S]*?)\.L_arr_length_\d+_fill_done:/);
      expect(fill).not.toBeNull();
      expect(fill?.[1]).not.toMatch(/\b(?:bl|call)\s/);
      const largeEntry = join(directory, "many.ts");
      writeFileSync(largeEntry, `function many(items: number[]): void { ${"items.length = 2;\n".repeat(40)} }\nmany([1, 2]);\n`);
      const large = compileToAssembly({ entry: largeEntry, arch, platform: "darwin", format: "macho" });
      expect(large.success, JSON.stringify(large.diagnostics)).toBe(true);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }, 120000);
}
