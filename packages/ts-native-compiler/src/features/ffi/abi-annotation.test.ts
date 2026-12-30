import { expect, test } from "bun:test";
import ts from "typescript";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { compileToAssembly } from "../../index.ts";
import { createNativeTsCompilerOptions } from "../../pipeline/compiler-options.ts";
import { collectSemanticErrors } from "../../pipeline/diagnostics.ts";
import { collectNativeAbiAnnotations, readNativeAbiAnnotation } from "./abi-annotation.ts";
import { lowerStatement } from "../../parser/lower.ts";
import { createLoweringContext } from "../../pipeline/lowering.ts";
import { collectTopLevelSymbolCollisions, planTopLevelSymbolRenames } from "../../pipeline/diagnostics.ts";

const evidenceDirectory = resolve("out/typed-core/abi-annotations");

function typedEntry(entry: string) {
  const program = ts.createProgram([entry, resolve("packages/ts-native-types/index.d.ts")], createNativeTsCompilerOptions());
  return { program, source: program.getSourceFile(entry)! };
}

test("the semantic boundary accepts only validated native ABI decorator placement", () => {
  const entry = resolve("fixtures/checks/native-abi/abi_annotation_alias.ts");
  const { program, source } = typedEntry(entry);
  const annotations = collectNativeAbiAnnotations(program, [source]);
  expect(annotations.errors).toEqual([]);
  expect(annotations.spans).toHaveLength(1);
  expect(annotations.cFunctionKeys.size).toBe(1);
  expect(collectSemanticErrors(program, [source]).map(diagnostic => diagnostic.code)).toEqual([1206]);
  expect(collectSemanticErrors(program, [source], annotations.spans)).toEqual([]);
  const context = createLoweringContext(source);
  context.nativeAbiCFunctionKeys = annotations.cFunctionKeys;
  context.nativeAbiRegistrationSites = annotations.registrationSites;
  const lowered = source.statements.filter(ts.isFunctionDeclaration).flatMap(statement => lowerStatement(statement, context));
  const functions = lowered.filter(statement => statement.kind === "function");
  expect(functions.map(statement => statement.rawAbi)).toEqual(["c", "value"]);
  expect(functions[1]!.rawAbiRawParams).toBe(true);
  expect(functions[1]!.rawAbiRawReturn).toBe(true);
  for (const arch of ["arm64", "x86_64"] as const) {
    const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
    expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
  }
});

test("strict TypeScript C ABI registration is resolved by native:ffi symbol and rejected outside its contract", () => {
  const entry = resolve("fixtures/checks/native-abi/abi_c_registration_kernel.ts");
  const { program, source } = typedEntry(entry);
  const accepted = collectNativeAbiAnnotations(program, [source]);
  expect(accepted.errors).toEqual([]);
  expect(accepted.cFunctionKeys.size).toBe(4);
  expect(accepted.registrationSites.size).toBe(4);

  mkdirSync(evidenceDirectory, { recursive: true });
  for (const [name, body, expected] of [
    ["duplicate", 'import { abi } from "native:ffi"; "use raw"; function entry(): number { return 1; } abi.c(entry); abi.c(entry);', "mais de uma vez"],
    ["nested", 'import { abi } from "native:ffi"; "use raw"; function entry(): number { return 1; } function inner(): void { abi.c(entry); }', "statement de topo"],
    ["decorator", 'import { abi } from "native:ffi"; @abi("c") function entry(): number { return 1; }', "abi.c(entry)"],
  ] as const) {
    const path = resolve(evidenceDirectory, `registration-${name}.ts`);
    writeFileSync(path, body);
    const { program, source } = typedEntry(path);
    const result = collectNativeAbiAnnotations(program, [source]);
    expect(result.errors.join("\n"), name).toContain(expected);
  }

  // Any module may register: the value lane boxes the raw words in the entry wrapper.
  const valueLane = resolve(evidenceDirectory, "registration-value-lane.ts");
  writeFileSync(valueLane, 'import { abi } from "native:ffi"; function entry(): number { return 1; } abi.c(entry);');
  const valueLaneProgram = typedEntry(valueLane);
  const valueLaneResult = collectNativeAbiAnnotations(valueLaneProgram.program, [valueLaneProgram.source]);
  expect(valueLaneResult.errors).toEqual([]);
  expect(valueLaneResult.cFunctionKeys.size).toBe(1);

  const shadow = resolve(evidenceDirectory, "registration-shadow.ts");
  writeFileSync(shadow, 'const abi = { c(fn: () => number): void {} }; "use raw"; function entry(): number { return 1; } abi.c(entry);');
  const shadowProgram = typedEntry(shadow);
  const shadowResult = collectNativeAbiAnnotations(shadowProgram.program, [shadowProgram.source]);
  expect(shadowResult.errors).toEqual([]);
  expect(shadowResult.cFunctionKeys.size).toBe(0);
});

test("registered C exports cannot be renamed by top-level collision planning", () => {
  mkdirSync(evidenceDirectory, { recursive: true });
  const registered = resolve(evidenceDirectory, "registration-collision-a.ts");
  const other = resolve(evidenceDirectory, "registration-collision-b.ts");
  writeFileSync(registered, 'import { abi } from "native:ffi"; "use raw"; export function exportedWord(value: number): number { return value; } abi.c(exportedWord);');
  writeFileSync(other, 'export function exportedWord(value: number): number { return value; }');
  const program = ts.createProgram([registered, other, resolve("packages/ts-native-types/index.d.ts")], createNativeTsCompilerOptions());
  const sources = [program.getSourceFile(registered)!, program.getSourceFile(other)!];
  const annotations = collectNativeAbiAnnotations(program, sources);
  expect(annotations.errors).toEqual([]);
  const plan = planTopLevelSymbolRenames({
    program, sources, collisions: collectTopLevelSymbolCollisions(sources),
    cFunctionKeys: annotations.cFunctionKeys,
  });
  expect(plan.renames.size).toBe(0);
  expect(plan.refused[0]?.reason).toContain("export de ABI");
});

test("annotation metadata reads a top-level AST without requiring parent pointers", () => {
  const source = ts.createSourceFile("parentless.ts", 'import { abi } from "native:ffi"; @abi("value") function entry(value: number): number { return value; }', ts.ScriptTarget.Latest, false);
  const fn = source.statements.find(ts.isFunctionDeclaration)!;
  const metadata = readNativeAbiAnnotation(fn, source);
  expect(metadata?.annotation.mode).toBe("value");
  expect(metadata?.decorator.getText(source)).toBe('@abi("value")');
});

test("native ABI placement does not suppress unknown decorators or neighboring type errors", () => {
  const unknownEntry = resolve("fixtures/checks/native-abi/abi_annotation_unknown.ts");
  const unknown = compileToAssembly({ entry: unknownEntry, arch: "arm64", platform: "darwin", format: "macho" });
  expect(unknown.success).toBe(false);
  expect(unknown.diagnostics.some(diagnostic => diagnostic.code === "TS1206")).toBe(true);
  const broken = compileToAssembly({ entry: resolve("fixtures/checks/native-abi/abi_annotation_neighbor_error.ts"), arch: "arm64", platform: "darwin", format: "macho" });
  expect(broken.success).toBe(false);
  expect(broken.diagnostics.some(diagnostic => diagnostic.code === "TS2322")).toBe(true);
  expect(broken.diagnostics.some(diagnostic => diagnostic.code === "TS1206")).toBe(false);
});

test("ABI metadata rejects malformed modes, flags, targets and duplicate annotations", () => {
  mkdirSync(evidenceDirectory, { recursive: true });
  for (const [name, body] of [
    ["invalid-mode", '@abi("invalid") function entry(): number { return 0; }'],
    ["invalid-flag", '@abi("value", "invalid") function entry(): number { return 0; }'],
    ["duplicate", '@abi("value") @abi("value") function entry(): number { return 0; }'],
    ["nested", 'function outer(): number { @abi("value") function entry(): number { return 0; } return 0; }'],
    ["missing-body", '@abi("value") declare function entry(): number;'],
    ["wrong-target", '@abi("value") class Entry {}'],
    ["removed-c", '@abi("c") function entry(): number { return 0; }'],
  ]) {
    const entry = resolve(evidenceDirectory, `${name}.ts`);
    writeFileSync(entry, `import { abi } from "native:ffi"; ${body}`);
    const { program, source } = typedEntry(entry);
    const annotations = collectNativeAbiAnnotations(program, [source]);
    expect(annotations.errors, name).toHaveLength(1);
    expect(annotations.spans, name).toHaveLength(0);
    const result = compileToAssembly({ entry, arch: "arm64", platform: "darwin", format: "macho" });
    expect(result.success, name).toBe(false);
  }
  const invalid = compileToAssembly({ entry: resolve("fixtures/checks/native-abi/abi_annotation_invalid.ts"), arch: "arm64", platform: "darwin", format: "macho" });
  expect(invalid.success).toBe(false);
  expect(invalid.diagnostics.some(diagnostic => diagnostic.message.includes('só aceita "raw-return" e "raw-param"'))).toBe(true);
  const removed = compileToAssembly({ entry: resolve("fixtures/checks/native-abi/abi_c_decorator_removed.ts"), arch: "arm64", platform: "darwin", format: "macho" });
  expect(removed.success).toBe(false);
  expect(removed.diagnostics.some(diagnostic => diagnostic.message.includes("abi.c(legacyEntry)"))).toBe(true);
});

test("a validated ABI decorator cannot exempt an unknown decorator in its modifier group", () => {
  mkdirSync(evidenceDirectory, { recursive: true });
  const entry = resolve(evidenceDirectory, "neighbor-decorator.ts");
  writeFileSync(entry, 'import { abi } from "native:ffi"; function other(): (target: unknown) => void { return function(target: unknown): void {}; } @abi("value") @other() function entry(): number { return 0; }');
  const { program, source } = typedEntry(entry);
  const annotations = collectNativeAbiAnnotations(program, [source]);
  expect(annotations.spans).toHaveLength(0);
  const errors = collectSemanticErrors(program, [source], annotations.spans);
  expect(errors).toHaveLength(1);
  expect(errors[0]!.code).toBe(1206);
  expect(source.text.slice(errors[0]!.start!, errors[0]!.start! + 13)).toBe('@abi("value")');
  const result = compileToAssembly({ entry, arch: "arm64", platform: "darwin", format: "macho" });
  expect(result.success).toBe(false);
  expect(result.diagnostics.some(diagnostic => diagnostic.code === "TS1206")).toBe(true);
});

for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} native C entries still execute address and pthread canaries`, () => {
    mkdirSync(evidenceDirectory, { recursive: true });
    for (const [fixture, expected] of [
      ["abi_c_address_of_roundtrip", "ABI_C_ADDRESSOF_ROUNDTRIP_DONE ok=1"],
      ["abi_c_pthread_mmap_counter", "A4_PTHREAD_COUNTER_DONE rc=0 counter=1000"],
      ["abi_c_word_params", "failures=0\nABI_C_WORD_PARAMS_PASS"],
    ]) {
      const result = compileToAssembly({ entry: resolve(`fixtures/checks/native-abi/${fixture}.ts`), arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const assembly = resolve(evidenceDirectory, `${fixture}-${arch}.s`);
      const executable = resolve(evidenceDirectory, `${fixture}-${arch}`);
      writeFileSync(assembly, result.assembly);
      const link = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", assembly, "-o", executable], { encoding: "utf8" });
      expect(link.status, link.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 30000 });
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe(expected);
    }
  }, 120000);
}

test("a name given to the FFI's addressOf is kept, and one given to a method of the program is not", () => {
  const folder = resolve(evidenceDirectory, "address-of"), entry = resolve(folder, "main.ts"), other = resolve(folder, "other.ts");
  mkdirSync(folder, { recursive: true });
  const refusedWith = (call: string): string[] => {
    writeFileSync(entry, `import { foreign } from "native:ffi";\nimport { places } from "./other.ts";\nfunction held(): void {}\nexport const at = ${call};\nexport const both = [foreign, places];\n`);
    writeFileSync(other, "class Places { addressOf(f: () => void): number { f(); return 1; } }\nexport const places = new Places();\nfunction held(): void {}\nheld();\n");
    const { program, source } = typedEntry(entry), sources = [program.getSourceFile(other)!, source];
    return planTopLevelSymbolRenames({ program, sources, collisions: collectTopLevelSymbolCollisions(sources) }).refused.map(({ collision }) => collision.name);
  };
  expect(refusedWith("foreign.addressOf(held)")).toEqual(["held"]);
  expect(refusedWith("places.addressOf(held)")).toEqual([]);
});
