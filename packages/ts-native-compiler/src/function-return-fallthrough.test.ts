import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import ts from "typescript";
import { compileToAssembly } from "./index.ts";
import { lowerStatement } from "./parser/lower.ts";
import { createNativeTsCompilerOptions } from "./pipeline/compiler-options.ts";
import { createLoweringContext } from "./pipeline/lowering.ts";
import { createWorkspaceAwareCompilerHost } from "./pipeline/workspace-modules.ts";

const entry = resolve(import.meta.dir, "../../../fixtures/checks/language/function_implicit_undefined_return.ts");

test("inferred optional return retains the checker contract through lowering", () => {
  const compilerOptions = createNativeTsCompilerOptions();
  const program = ts.createProgram([entry, resolve("packages/ts-native-types/index.d.ts")], compilerOptions,
    createWorkspaceAwareCompilerHost({ compilerOptions, projectRoot: process.cwd() }));
  const source = program.getSourceFile(entry)!;
  const context = createLoweringContext(source);
  context.checkerByFile = new Map([[source.fileName, program.getTypeChecker()]]);
  const statements = source.statements.flatMap((statement) => lowerStatement(statement, context));
  expect(statements.find((statement) => statement.kind === "function" && statement.name === "maybeName"))
    .toMatchObject({ returnType: "unknown", returnTypeSource: "checker" });
});

for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} returns undefined on fallthrough and bare return`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-return-fallthrough-"));
    try {
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const assembly = join(directory, "return.s");
      const executable = join(directory, "return");
      writeFileSync(assembly, result.assembly);
      const linked = spawnSync("clang", ["-arch", arch, assembly, "-o", executable], { encoding: "utf8" });
      expect(linked.status, linked.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 10000 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe("FUNCTION_IMPLICIT_UNDEFINED_RETURN_PASS");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, 120000);
}
