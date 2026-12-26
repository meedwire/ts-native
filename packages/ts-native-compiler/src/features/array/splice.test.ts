import { expect, test } from "bun:test";
import ts from "typescript";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileToAssembly } from "../../index.ts";
import { lowerStatement } from "../../parser/lower.ts";
import { createLoweringContext } from "../../pipeline/lowering.ts";
import { resolveNativeArrayPass } from "./resolve-pass.ts";
import { NATIVE_TS_ARRAY_INTRINSICS } from "../ts/catalog.ts";

test("splice type proof rewrites typed receivers and preserves own non-array methods", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-splice-ir-"));
  try {
    const entry = join(directory, "entry.ts");
    writeFileSync(entry, `function typed(items: number[]): number[] { return items.splice(0, 1); }
function own(custom: { splice: (start: number, count: number) => number }): number { return custom.splice(0, 1); }
`);
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ESNext, strict: true };
    const program = ts.createProgram([entry], options, ts.createCompilerHost(options, true));
    const source = program.getSourceFile(entry);
    if (!source) throw new Error("missing splice source");
    const context = createLoweringContext(source);
    const statements = source.statements.flatMap((statement) => lowerStatement(statement, context));
    const resolved = resolveNativeArrayPass({ statements, checker: program.getTypeChecker(), orderedSources: [source] });
    const typed = resolved.find((statement) => statement.kind === "function" && statement.name === "typed");
    const own = resolved.find((statement) => statement.kind === "function" && statement.name === "own");
    if (!typed || typed.kind !== "function" || !own || own.kind !== "function") throw new Error("missing splice IR functions");
    expect(typed.body[0]).toMatchObject({ kind: "return", value: { kind: "Call",
      callee: { kind: "Identifier", name: NATIVE_TS_ARRAY_INTRINSICS.spliceNative } } });
    expect(own.body[0]).toMatchObject({ kind: "return", value: { kind: "Call",
      callee: { kind: "MemberAccess", property: "splice" } } });
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

const architectures: ("arm64" | "x86_64")[] = ["arm64", "x86_64"];
for (const arch of architectures) {
  test.skipIf(process.platform !== "darwin")(`${arch} splice preserves removals, insertion, aliases, bounds and one evaluation`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-splice-run-"));
    try {
      const entry = resolve("fixtures/checks/classes/class_array_splice.ts");
      const nodeSource = readFileSync(entry, "utf8").replace('import { console } from "native:console";', 'import console from "node:console";');
      const nodeEntry = join(directory, "node.ts"); writeFileSync(nodeEntry, nodeSource);
      const baseline = spawnSync("node", [nodeEntry], { encoding: "utf8", timeout: 10000 });
      expect(baseline.status, baseline.stdout + baseline.stderr).toBe(0);
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      // Copy loops are linear and contain no dispatch, calls or allocation.
      const loops = [...result.assembly.matchAll(/\.L_arr_splice_\d+_(?:removed|shift|shift_left|shift_right)_loop:([\s\S]*?)(?=\.L_arr_splice_\d+_[a-z_]+_done:)/g)];
      expect(loops.length).toBeGreaterThan(10);
      for (const loop of loops) expect(loop[1]).not.toMatch(/\b(?:bl|call)\s/);
      const assembly = join(directory, "splice.s"); const executable = join(directory, "splice");
      writeFileSync(assembly, result.assembly);
      const linked = spawnSync("clang", ["-arch", arch, assembly, "-o", executable], { encoding: "utf8", timeout: 30000 });
      expect(linked.status, linked.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 10000 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe("CLASS_ARRAY_SPLICE_PASS");
      expect(run.stdout.trim()).toBe(baseline.stdout.trim());
      const largeEntry = join(directory, "many.ts");
      writeFileSync(largeEntry, `function many(items: number[]): void { ${"items.splice(0, 0);\n".repeat(40)} }\nmany([1, 2]);\n`);
      const large = compileToAssembly({ entry: largeEntry, arch, platform: "darwin", format: "macho" });
      expect(large.success, JSON.stringify(large.diagnostics)).toBe(true);
      const removeStart = result.assembly.indexOf("_removeFirst:");
      const removeEnd = result.assembly.indexOf(".globl ", removeStart + 1);
      const removal = result.assembly.slice(removeStart, removeEnd);
      expect(removal).not.toMatch(/\b(?:bl|call)\s+_ntsc_(?:get|set)_property\b/);
      expect(removal.match(/\b(?:bl|call)\s+_ntsc_alloc_heap\b/g)).toHaveLength(1);
      expect(removal.match(/\b(?:bl|call)\s+_ntsc_alloc_raw\b/g)).toHaveLength(1);
      expect(removal).toContain("_tail_done");
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }, 120000);
}
