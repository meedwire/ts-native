import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import ts from "typescript";
import { compileToAssembly } from "../../index.ts";
import { resolveTypedLayoutPass } from "../../optimizer/resolve-typed-layout-pass.ts";
import { lowerStatement } from "../../parser/lower.ts";
import { createLoweringContext } from "../../pipeline/lowering.ts";

const typedUpdatesSource = `interface State { value: number; other: number; }
function key(): "value" | "other" { return "value"; }
function numericKey(): -1 | 2 { return -1; }
function maybeKey(): "value" | undefined { return undefined; }
function updates(state: State): number {
  const old = state.value++;
  const current = ++state.value;
  state.value--;
  --state.value;
  return old + current;
}
function keyedUpdates(state: State): number {
  const old = state[key()]++;
  const current = ++state[key()];
  state[key()]--;
  --state[key()];
  return old + current;
}
const state: State = { value: 5, other: 10 };
updates(state);
keyedUpdates(state);
`;

test("typed property updates retain field dispatch and avoid generic lookup", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-property-update-ir-"));
  try {
    const entry = join(directory, "updates.ts");
    writeFileSync(entry, typedUpdatesSource);
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ESNext };
    const program = ts.createProgram([entry], options, ts.createCompilerHost(options, true));
    const source = program.getSourceFile(entry)!;
    const context = createLoweringContext(source);
    const statements = source.statements.flatMap((statement) => lowerStatement(statement, context));
    statements.push(...context.hoistedFunctions);
    expect(statements.find((statement) => statement.kind === "function" && statement.name === "key")).toMatchObject({ returnType: "string" });
    expect(statements.find((statement) => statement.kind === "function" && statement.name === "numericKey")).toMatchObject({ returnType: "number" });
    expect(statements.find((statement) => statement.kind === "function" && statement.name === "maybeKey")).toMatchObject({ returnType: "unknown" });
    const resolved = resolveTypedLayoutPass({ statements, checker: program.getTypeChecker(), orderedSources: [source], arch: "arm64" });
    const updates: Record<string, unknown>[] = [];
    function visit(value: unknown): void {
      if (!value || typeof value !== "object") return;
      const node = value as Record<string, unknown>;
      if (node.kind === "PrefixIncDec" || node.kind === "PostfixIncDec") updates.push(node);
      for (const child of Object.values(node)) visit(child);
    }
    visit(resolved);
    expect(updates).toHaveLength(8);
    for (const update of updates) {
      const target = update.target as Record<string, unknown>;
      const dispatch = target.typedDispatch as { cases: unknown[] };
      expect(dispatch.cases).toContainEqual(expect.objectContaining({ field: "value", fieldOffset: 32 }));
    }
    for (const arch of ["arm64", "x86_64"] as const) {
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      // By name only for an object of another shape (KNOWN_ISSUES §178): a comparison of the shape comes before each of those calls. The
      // program's own: the runtime's helpers that go by name come after it.
      const own = result.assembly.split(/^\s*_ntsc_(?:get|set)_property\w*:/m)[0]!;
      const beforeByName = own.split(/^\s*(?:bl|call)\s+_ntsc_(?:get|set)_property/m).slice(0, -1);
      expect(beforeByName.length).toBeGreaterThanOrEqual(8);
      for (const before of beforeByName) expect(before.includes(".L_typed_shape_not_ref_")).toBe(true);
      expect(result.assembly).toContain(".L_num_add_fast_");
      expect(result.assembly).toContain(".L_num_sub_fast_");
      expect(result.assembly.match(/\b(?:bl|call)\s+__ntsc_fn_key\b/g)).toHaveLength(4);
      const numericHelper = result.assembly.split("_ntsc_number_from_value_runtime:")[1]!.split(".globl ")[0]!;
      expect(numericHelper).not.toMatch(/^\s*(?:bl|call)\s/m);
      const fastUpdates = [...result.assembly.matchAll(/\.L_num_(add|sub)_fast_\d+:([\s\S]*?)\.L_num_\1_done_\d+:/g)];
      expect(fastUpdates.length).toBeGreaterThanOrEqual(8);
      for (const fastUpdate of fastUpdates) expect(fastUpdate[2]).not.toMatch(/^\s*(?:bl|call)\s/m);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} executes class property updates with one receiver evaluation`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-property-update-run-"));
    try {
      const result = compileToAssembly({ entry: resolve(import.meta.dir, "../../../../../fixtures/checks/classes/class_property_updates.ts"), arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const assembly = join(directory, "updates.s");
      const executable = join(directory, "updates");
      writeFileSync(assembly, result.assembly);
      const linked = spawnSync("clang", ["-arch", arch, assembly, "-o", executable], { encoding: "utf8" });
      expect(linked.status, linked.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 30000 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe("CLASS_PROPERTY_UPDATES_PASS");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, 120000);
}

for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} ToNumber preserves Numbers and converts primitive Values without allocation`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-to-number-"));
    try {
      const result = compileToAssembly({
        entry: resolve(import.meta.dir, "../../../../../fixtures/checks/classes/class_property_updates.ts"),
        arch, platform: "darwin", format: "macho", artifactMode: "shared",
      });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const assembly = join(directory, "updates.s");
      const library = join(directory, "updates.dylib");
      const harness = join(directory, "host.c");
      const executable = join(directory, "host");
      writeFileSync(assembly, result.assembly);
      writeFileSync(harness, `#include <dlfcn.h>
#include <stdint.h>
int main(int argc, char **argv) {
  void *library = dlopen(argv[1], RTLD_NOW);
  if (!library) return 1;
  uintptr_t (*toNumber)(uintptr_t) = dlsym(library, "ntsc_number_from_value_runtime");
  if (!toNumber) return 2;
  uintptr_t inputs[] = {1, 9, (uintptr_t)-7, 34, 42, 50, 10, 18, 26, 2};
  uintptr_t expected[] = {1, 9, (uintptr_t)-7, 34, 42, 50, 1, 1, 9, 34};
  for (int i = 0; i < 10; i++) if (toNumber(inputs[i]) != expected[i]) return 10 + i;
  struct { uintptr_t kind, flags, shape, size; double value; } number = {6, 0, 0, 8, 1.5};
  uintptr_t pointer = (uintptr_t)&number;
  if (toNumber(pointer) != pointer || number.value != 1.5) return 30;
  return 0;
}`);
      for (const args of [["-arch", arch, "-dynamiclib", assembly, "-o", library], ["-arch", arch, harness, "-o", executable]]) {
        const linked = spawnSync("clang", args, { encoding: "utf8" });
        expect(linked.status, linked.stderr).toBe(0);
      }
      const run = spawnSync("arch", [`-${arch}`, executable, library], { encoding: "utf8", timeout: 30000 });
      expect(run.status, run.stderr).toBe(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, 120000);
}
