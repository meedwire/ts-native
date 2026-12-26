import { expect, test } from "bun:test";
import ts from "typescript";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";
import { lowerExpression, lowerStatement } from "../../parser/lower.ts";
import { createLoweringContext } from "../../pipeline/lowering.ts";
import { createNativeTsCompilerOptions } from "../../pipeline/compiler-options.ts";
import { resolveNativeStringPass } from "./resolve-pass.ts";
import { resolveNativeArrayPass } from "../array/resolve-pass.ts";
import { usesNativeStringMembers } from "./resolve-pass.ts";

test("optional parameter facts include undefined in functions and closures", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-optional-facts-"));
  try {
    const entry = join(directory, "optional.ts");
    writeFileSync(entry, "function optional(fn?: () => void, text?: string, count?: number) {}\nconst arrow = (fn?: () => void) => typeof fn;\nfunction defaulted(fn: () => void = () => {}) {}\n");
    const program = ts.createProgram([entry], createNativeTsCompilerOptions());
    const source = program.getSourceFile(entry)!;
    const context = createLoweringContext(source);
    context.checkerByFile = new Map([[entry, program.getTypeChecker()]]);
    const optional = lowerStatement(source.statements[0]!, context)[0];
    expect(optional).toMatchObject({ kind: "function", paramTypes: ["unknown", "unknown", "unknown"] });
    const arrowStatement = source.statements[1]!;
    if (!ts.isVariableStatement(arrowStatement)) throw new Error("arrow fixture missing");
    lowerExpression(arrowStatement.declarationList.declarations[0]!.initializer!, context);
    expect(context.hoistedFunctions[context.hoistedFunctions.length - 1]).toMatchObject({ paramTypes: ["unknown"] });
    expect(lowerStatement(source.statements[2]!, context)[0]).toMatchObject({ paramTypes: ["function"] });
    const unchecked = createLoweringContext(source);
    expect(lowerStatement(source.statements[0]!, unchecked)[0]).toMatchObject({ paramTypes: ["unknown", "unknown", "unknown"] });
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("primitive transforms query the checker owning each runtime AST", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-runtime-facts-"));
  try {
    const user = join(directory, "user.ts");
    const runtime = join(directory, "runtime.ts");
    writeFileSync(user, "export const user = 1;");
    writeFileSync(runtime, "function measure(value: string) { return value.length; }\nfunction append(values: number[]) { values.push(1); values.length = 0; return values.pop(); }");
    const userProgram = ts.createProgram([user], createNativeTsCompilerOptions());
    const runtimeProgram = ts.createProgram([runtime], createNativeTsCompilerOptions());
    const source = runtimeProgram.getSourceFile(runtime)!;
    const owner = runtimeProgram.getTypeChecker();
    const checkerByFile = new Map([[runtime, owner]]);
    const context = createLoweringContext(source);
    context.checkerByFile = checkerByFile;
    const statements = source.statements.flatMap((statement) => lowerStatement(statement, context));
    // A foreign checker must never supply facts for the runtime AST.
    const foreign = new Proxy(userProgram.getTypeChecker(), {
      get(target, property, receiver) {
        if (property === "getTypeAtLocation") return () => { throw new Error("foreign checker queried"); };
        return Reflect.get(target, property, receiver);
      },
    });
    const params = { statements, checker: foreign, checkerByFile, orderedSources: [source] };
    expect(usesNativeStringMembers(params)).toBe(true);
    const stringResult = resolveNativeStringPass(params);
    expect(stringResult[0]).toMatchObject({ kind: "function", body: [{ kind: "return", value: {
      kind: "Call", callee: { kind: "Identifier", name: "__ntsc_string_length_api" },
    } }] });
    const arrayResult = resolveNativeArrayPass(params);
    expect(arrayResult[1]).toMatchObject({ kind: "function", body: [
      { kind: "expr", ir: { kind: "Call", callee: { name: "__ntsc_array_push_native" } } },
      { kind: "expr", ir: { kind: "Assignment", target: { receiverType: "array" } } },
      { kind: "return", value: { kind: "Call", callee: { name: "__ntsc_array_pop_native" } } },
    ] });
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("toString belongs to the pass of its own type", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-member-catalog-"));
  try {
    const entry = join(directory, "members.ts");
    writeFileSync(entry, "function text(value: string) { return value.toString(); }\nfunction array(value: number[]) { return value.toString(); }");
    const program = ts.createProgram([entry], createNativeTsCompilerOptions());
    const source = program.getSourceFile(entry)!;
    const checker = program.getTypeChecker();
    const checkerByFile = new Map([[entry, checker]]);
    const context = createLoweringContext(source);
    context.checkerByFile = checkerByFile;
    const statements = source.statements.flatMap((statement) => lowerStatement(statement, context));
    const params = { statements, checker, checkerByFile, orderedSources: [source] };
    expect(usesNativeStringMembers(params)).toBe(false);
    // The text of a string is itself since the lowering, and that of an array is only of the pass of arrays.
    expect(resolveNativeStringPass(params)).toEqual(statements);
    const arrays = resolveNativeArrayPass(params);
    expect(arrays[0]).toEqual(statements[0]);
    expect(arrays[1]).toMatchObject({ kind: "function", body: [{ kind: "return", value: { kind: "Call", callee: { name: "__ntsc_array_join" } } }] });
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

for (const arch of ["arm64", "x86_64"] as const) {
  test(`${arch}: runtime capability discovery keeps performance.now minimal`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-runtime-capabilities-"));
    try {
      const entry = join(directory, "now.ts");
      writeFileSync(entry, 'import { performance } from "native:performance";\nconst now = performance.now();');
      const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      // Boolean assertions keep failure output bounded: do not print assembly.
      for (const helper of ["__ntsc_perf_mark", "__ntsc_perf_measure", "__ntsc_perf_observe", "__ntsc_perf_entry", "__ntsc_string_length_api"]) {
        expect(result.assembly.includes(helper), helper).toBe(false);
      }
      expect(result.assembly.includes("clock_gettime_nsec_np")).toBe(true);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
}

const canaries = [
  { entry: "fixtures/checks/language/optional_parameter_typeof.ts", marker: "OPTIONAL_PARAMETER_TYPEOF_PASS" },
  { entry: "fixtures/checks/native-buffer/buffer_runtime_string.ts", marker: "BUFFER_RUNTIME_STRING_PASS" },
  { entry: "fixtures/checks/native-net/net_echo.ts", marker: "client close false" },
];
for (const arch of ["arm64", "x86_64"] as const) {
  for (const canary of canaries) {
    test.skipIf(process.platform !== "darwin")(`${arch}: ${canary.marker} preserves runtime type facts at O2`, () => {
      const directory = mkdtempSync(join(tmpdir(), "ntsc-runtime-facts-"));
      try {
        const result = compileToAssembly({ entry: resolve(canary.entry), arch, platform: "darwin", format: "macho", optLevel: "O2" });
        expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
        const assembly = join(directory, "canary.s");
        const executable = join(directory, "canary");
        writeFileSync(assembly, result.assembly);
        const link = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", assembly, "-o", executable], { encoding: "utf8", timeout: 30000 });
        expect(link.status, link.stderr).toBe(0);
        const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 10000 });
        expect(run.status, run.stdout + run.stderr).toBe(0);
        expect(run.stderr).toBe("");
        expect(run.stdout.trim().split("\n").pop()).toBe(canary.marker);
      } finally { rmSync(directory, { recursive: true, force: true }); }
    }, 120000);
  }
}
