import { expect, test } from "bun:test";
import ts from "typescript";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileToAssembly } from "../index.ts";
import { createNativeTsCompilerOptions } from "./compiler-options.ts";
import { createWorkspaceAwareCompilerHost } from "./workspace-modules.ts";
import { createLoweringContext } from "./lowering.ts";
import { lowerStatement } from "../parser/lower.ts";

test("inferred bindings and optional function returns retain TypeScript types", () => {
  const entry = resolve("fixtures/checks/language/typed_inference_core.ts");
  const compilerOptions = createNativeTsCompilerOptions();
  const program = ts.createProgram([entry, resolve("packages/ts-native-types/index.d.ts")], compilerOptions,
    createWorkspaceAwareCompilerHost({ compilerOptions, projectRoot: process.cwd() }));
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry)!;
  const types = new Map<string, string>();
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        types.set(declaration.name.getText(), checker.typeToString(checker.getTypeAtLocation(declaration.name)));
      }
    }
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      const signature = checker.getSignatureFromDeclaration(statement)!;
      types.set(statement.name.text, checker.typeToString(checker.getReturnTypeOfSignature(signature)));
    }
  }
  expect(types.get("immutableName")).toBe('"Fernanda"');
  expect(types.get("mutableName")).toBe("string");
  expect(types.get("getTypedName")).toBe("string");
  expect(types.get("getTypedAge")).toBe("number | undefined");
  expect(types.get("getMaybeName")).toBe('"Fernanda" | undefined');
  const context = createLoweringContext(source);
  context.checkerByFile = new Map([[source.fileName, checker]]);
  const statements = source.statements.flatMap((statement) => lowerStatement(statement, context));
  expect(statements.find((statement) => statement.kind === "function" && statement.name === "getTypedName"))
    .toMatchObject({ returnType: "string", returnTypeSource: "checker" });
  expect(statements.find((statement) => statement.kind === "function" && statement.name === "getTypedAge"))
    .toMatchObject({ returnType: "unknown", returnTypeSource: "checker" });
  expect(statements.find((statement) => statement.kind === "function" && statement.name === "getMaybeName"))
    .toMatchObject({ returnType: "unknown", returnTypeSource: "checker" });
});

for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} uses inferred field returns at native call sites`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-typed-return-"));
    try {
      const result = compileToAssembly({ entry: resolve("fixtures/checks/language/typed_inference_core.ts"), arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const assembly = join(directory, "typed.s");
      const executable = join(directory, "typed");
      writeFileSync(assembly, result.assembly);
      const linked = spawnSync("clang", ["-arch", arch, assembly, "-o", executable], { encoding: "utf8" });
      expect(linked.status, linked.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 10000 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe("TYPED_INFERENCE_CORE_PASS");
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }, 120000);
}

test("type violations are rejected before assembly instead of changing inferred bindings", () => {
  const bindings = compileToAssembly({ entry: resolve("fixtures/checks/language/typed_invalid_bindings.ts") });
  expect(bindings.success).toBe(false);
  expect(bindings.assembly).toBe("");
  expect(bindings.diagnostics.map((diagnostic) => diagnostic.code)).toContain("TS2588");
  expect(bindings.diagnostics.filter((diagnostic) => diagnostic.code === "TS2322")).toHaveLength(2);
  const optional = compileToAssembly({ entry: resolve("fixtures/checks/language/typed_invalid_optional_return.ts") });
  expect(optional.success).toBe(false);
  expect(optional.diagnostics.some((diagnostic) => diagnostic.code === "TS2322" && diagnostic.message.includes("undefined"))).toBe(true);
});

test("arrow and function expression return hints use signatures, including aliases and mixed unions", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-return-hints-"));
  try {
    const entry = join(directory, "entry.ts");
    writeFileSync(entry, `type DisplayName = string;
interface User { name: string; age?: number; }
const readName = (user: User) => user.name;
const readAlias = function(user: User): DisplayName { return user.name; };
const readAge = (user: User) => user.age;
`);
    const options = createNativeTsCompilerOptions();
    const program = ts.createProgram([entry], options, ts.createCompilerHost(options, true));
    const source = program.getSourceFile(entry)!;
    const context = createLoweringContext(source);
    context.checkerByFile = new Map([[source.fileName, program.getTypeChecker()]]);
    source.statements.flatMap((statement) => lowerStatement(statement, context));
    expect(context.hoistedFunctions.filter((statement) => statement.kind === "function")
      .map((statement) => statement.kind === "function" ? [statement.returnType, statement.returnTypeSource] : []))
      .toEqual([["string", "checker"], ["string", "checker"], ["unknown", "checker"]]);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("compiled sources cannot hide type errors behind a dependency import or missing annotation", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-typed-contract-"));
  const entry = join(directory, "entry.ts");
  try {
    writeFileSync(join(directory, "dependency.ts"), 'export const invalid: string = 32;');
    writeFileSync(entry, 'import { invalid } from "./dependency";');
    expect(compileToAssembly({ entry }).success).toBe(false);
    writeFileSync(entry, "function untyped(value) { return value; }");
    expect(compileToAssembly({ entry }).diagnostics.some((diagnostic) => diagnostic.code === "TS7006")).toBe(true);
    writeFileSync(entry, 'const value = "name"; if (value === 32) {}');
    expect(compileToAssembly({ entry }).diagnostics.some((diagnostic) => diagnostic.code === "TS2367")).toBe(true);
    writeFileSync(entry, 'const value = 2; switch (value) { case 1: break; }');
    expect(compileToAssembly({ entry }).diagnostics.some((diagnostic) => diagnostic.code === "TS2678")).toBe(true);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("typed field getters emit fixed-offset loads without runtime lookup or allocation", () => {
  for (const arch of ["arm64", "x86_64"] as const) {
    const result = compileToAssembly({ entry: resolve("fixtures/checks/language/typed_inference_core.ts"), arch, platform: "darwin", format: "macho" });
    expect(result.success, result.diagnostics.map((diagnostic) => diagnostic.formatted).join("\n")).toBe(true);
    for (const name of ["getTypedName", "getTypedAge"]) {
      const start = result.assembly.indexOf(`_${name}:`);
      expect(start).toBeGreaterThan(0);
      const next = result.assembly.indexOf(".globl ", start + 1);
      const body = result.assembly.slice(start, next < 0 ? undefined : next);
      // The read by name is only for an object of another shape (KNOWN_ISSUES §178): it is left out of the path of this one.
      const guarded = /typed_shape_not_ref_\d+:[\s\S]*?typed_field_shape_ok_\d+:/g;
      expect(body.match(guarded)?.length).toBe(1);
      expect(body.replace(guarded, "")).not.toMatch(/(?:bl|call)\s+_ntsc_(?:get_property|set_property|alloc|gc_alloc)[A-Za-z0-9_]*\b/);
    }
    expect(result.assembly).toContain(".L_ntsc_static_string_");
  }
});
