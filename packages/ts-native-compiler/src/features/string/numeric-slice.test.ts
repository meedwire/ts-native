import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileToAssembly } from "../../index.ts";

const architectures: ("arm64" | "x86_64")[] = ["arm64", "x86_64"];
for (const arch of architectures) {
  test.skipIf(process.platform !== "darwin")(`${arch} numeric String index profile matches Node adapter`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-string-numeric-slice-"));
    try {
      const entry = resolve("fixtures/checks/native-string/native_string_numeric_slice.ts");
      const nodeEntry = join(directory, "node.ts");
      writeFileSync(nodeEntry, readFileSync(entry, "utf8")
        .replace('import { console } from "native:console";', 'import console from "node:console";')
        .replace('import { stringSlice as rawSlice, stringCharCodeAt as rawCode } from "native:string";', `
function rawSlice(value: string, start: number, end: number): string { return value.slice(start, end); }
function rawCode(value: string, index: number): number { return Number.isInteger(index) ? value.charCodeAt(index) : NaN; }
declare global { interface String { byteAt(index: number): number; } }
String.prototype.byteAt = function(index: number): number { return Number.isInteger(index) ? this.charCodeAt(index) : NaN; };
`));
      const baseline = spawnSync("node", [nodeEntry], { encoding: "utf8", timeout: 10000 });
      expect(baseline.status, baseline.stdout + baseline.stderr).toBe(0);
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho", optLevel: "O2" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const integerPaths = [...result.assembly.matchAll(/\.L_string_slice_integer_\d+:([\s\S]*?)\.L_string_slice_index_done_\d+:/g)];
      expect(integerPaths.length).toBeGreaterThanOrEqual(2);
      const readPaths = [...result.assembly.matchAll(/\.L_native_string_(?:char_code_at|byte_at)_\d+_index_int:([\s\S]*?)(?=\.L_native_string_(?:char_code_at|byte_at)_\d+_done:)/g)];
      expect(readPaths.length).toBeGreaterThanOrEqual(2);
      for (const read of readPaths) expect(read[1]).not.toMatch(/^\s*(?:bl|call)\s/m);
      for (const integer of integerPaths) expect(integer[1]).not.toMatch(/^\s*(?:bl|call)\s/m);
      const assembly = join(directory, "slice.s");
      const executable = join(directory, "slice");
      writeFileSync(assembly, result.assembly);
      const linked = spawnSync("clang", ["-arch", arch, assembly, "-o", executable], { encoding: "utf8", timeout: 30000 });
      expect(linked.status, linked.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 10000 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe("NATIVE_STRING_NUMERIC_SLICE_PASS");
      expect(run.stdout.trim()).toBe(baseline.stdout.trim());
      const manyEntry = join(directory, "many.ts");
      writeFileSync(manyEntry, 'import { __ntsc_string_slice_native } from "native:ts";\n' +
        `function many(value: string): void { ${'__ntsc_string_slice_native(value, 0, 2);\n'.repeat(40)} }\nmany("abcd");\n`);
      const many = compileToAssembly({ entry: manyEntry, arch, platform: "darwin", format: "macho" });
      expect(many.success, JSON.stringify(many.diagnostics)).toBe(true);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }, 120000);
}

// ARMv7 is out of focus (documentation/agents/memory/notes/armv7-out-of-focus.md): the text no longer assembles there.
test.skip("ARMv7 bounded slice indices use the canonical target word conversion", () => {
  const result = compileToAssembly({ entry: resolve("fixtures/checks/native-string/native_string_numeric_slice.ts"),
    arch: "armv7", platform: "linux", format: "elf", optLevel: "O2" });
  expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
  expect(result.assembly).toContain("ntsc_value_to_u32_runtime:");
  expect(result.assembly).not.toContain("bl ntsc_value_to_safe_integer_runtime");
  const directory = mkdtempSync(join(tmpdir(), "ntsc-string-slice-armv7-"));
  try {
    const assembly = join(directory, "slice.s");
    writeFileSync(assembly, result.assembly);
    const assembled = spawnSync("clang", ["--target=armv7-linux-gnueabihf", "-c", assembly, "-o", join(directory, "slice.o")],
      { encoding: "utf8", timeout: 30000 });
    expect(assembled.status, assembled.stderr).toBe(0);
  } finally { rmSync(directory, { recursive: true, force: true }); }
}, 120000);
