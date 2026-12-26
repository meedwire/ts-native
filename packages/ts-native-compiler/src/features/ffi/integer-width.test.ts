import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import ts from "typescript";
import { compileToAssembly } from "../../index.ts";
import { collectNativeFfiBindingsFromSources } from "./bindings.ts";
import { createNativeTsCompilerOptions } from "../../pipeline/compiler-options.ts";

const evidenceDirectory = resolve("out/typed-core/ffi-integer-width");

function typedProgram(entry: string) {
  const program = ts.createProgram([entry, resolve("packages/ts-native-types/index.d.ts")], createNativeTsCompilerOptions({ strict: true, noEmit: true }));
  const source = program.getSourceFile(entry)!;
  return { program, source, binding: collectNativeFfiBindingsFromSources([source], program.getTypeChecker()) };
}

test("native i64/u64 are opaque types and never assignable to numeric arithmetic", () => {
  const entry = resolve("fixtures/checks/native-ffi/native_ffi_i64_opaque_type_errors.ts");
  const { program, source } = typedProgram(entry);
  const errors = program.getSemanticDiagnostics(source).filter(diagnostic => diagnostic.category === ts.DiagnosticCategory.Error);
  expect(errors.map(diagnostic => diagnostic.code).sort()).toEqual([2322, 2322, 2322, 2345, 2365]);
  const result = compileToAssembly({ entry, arch: "arm64", platform: "darwin", format: "macho" });
  expect(result.success).toBe(false);
  expect(result.diagnostics.some(diagnostic => diagnostic.message.includes("not assignable"))).toBe(true);
});

test("wide numeric union is input-only and cannot mix signed and unsigned native types", () => {
  const entry = resolve("fixtures/checks/native-ffi/native_ffi_i64_invalid_unions.ts");
  const { binding } = typedProgram(entry);
  expect(binding.errors).toHaveLength(2);
  expect(binding.errors.some(error => error.includes("retorno FFI"))).toBe(true);
  expect(binding.errors.some(error => error.includes("parâmetro FFI"))).toBe(true);
  const result = compileToAssembly({ entry, arch: "arm64", platform: "darwin", format: "macho" });
  expect(result.success).toBe(false);
  expect(result.diagnostics.some(diagnostic => diagnostic.message.includes("native:ffi"))).toBe(true);
});

test("FFI resolves actual aliases and native declaration provenance while preserving jlong", () => {
  mkdirSync(evidenceDirectory, { recursive: true });
  const entry = resolve(evidenceDirectory, "opaque-aliases.ts");
  writeFileSync(entry, `import { foreign, type i64 as Signed, type u64 as Unsigned, type jlong } from "native:ffi";
import type { JLong } from "native:jni";
type Input = number | Signed; type Exact = Signed; type i64 = number; interface u64 { unrelated: boolean; }
const lib = foreign.lib("c");
const valid = lib.fn<(value: Input) => Exact>("llabs");
const unsigned = lib.fn<(value: Unsigned | number) => Unsigned>("llabs");
const primitiveAlias = lib.fn<(value: i64) => i64>("labs");
const fakeNominal = lib.fn<(value: u64) => u64>("llabs");
const legacy = lib.fn<(value: jlong) => jlong>("llabs");
const legacyJni = lib.fn<(value: JLong) => JLong>("llabs");`);
  const { binding } = typedProgram(entry);
  expect(binding.errors).toHaveLength(1);
  expect(binding.functionBindings.get("valid")!.ffi.paramTypes[0]!.kind).toBe("i64");
  expect(binding.functionBindings.get("valid")!.ffi.returnType.kind).toBe("i64");
  expect(binding.functionBindings.get("unsigned")!.ffi.paramTypes[0]!.kind).toBe("u64");
  expect(binding.functionBindings.get("unsigned")!.ffi.returnType.kind).toBe("u64");
  expect(binding.functionBindings.get("primitiveAlias")!.ffi.returnType).toEqual({ kind: "integer", typeName: "number" });
  expect(binding.functionBindings.has("fakeNominal")).toBe(false);
  expect(binding.functionBindings.get("legacy")!.ffi.returnType.kind).toBe("i64");
  expect(binding.functionBindings.get("legacyJni")!.ffi.returnType.kind).toBe("i64");
});

function build(entry: string, name: string, arch: "arm64" | "x86_64"): string {
  mkdirSync(evidenceDirectory, { recursive: true });
  const result = compileToAssembly({ entry, arch, platform: "darwin", format: "macho" });
  expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
  const assembly = resolve(evidenceDirectory, `${name}-${arch}.s`);
  const executable = resolve(evidenceDirectory, `${name}-${arch}`);
  writeFileSync(assembly, result.assembly!);
  const link = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", assembly, "-o", executable], { encoding: "utf8" });
  expect(link.status, link.stderr).toBe(0);
  return executable;
}

for (const fixture of ["native_ffi_integer_width", "native_ffi_ioctl_socket"]) {
  for (const arch of ["arm64", "x86_64"] as const) {
    test.skipIf(process.platform !== "darwin")(`${arch} ${fixture} preserves native integer width`, () => {
      const executable = build(resolve(`fixtures/checks/native-ffi/${fixture}.ts`), fixture, arch);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 30000 });
      writeFileSync(resolve(evidenceDirectory, `${fixture}-${arch}.run.log`), `${run.stdout}${run.stderr}`);
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe(`${fixture.toUpperCase()}_PASS`);
    }, 120000);
  }
}

for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} text returned by C is a copy`, () => {
    const executable = build(resolve("fixtures/checks/native-ffi/native_ffi_utf8_return_copy.ts"), "native_ffi_utf8_return_copy", arch);
    const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 30000 });
    expect(run.status, run.stdout + run.stderr).toBe(0);
    expect(run.stdout).toContain("NATIVE_FFI_UTF8_RETURN_COPY_DONE");
  }, 120000);
}

for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} wide FFI numbers reject unsupported values before the C call`, () => {
    for (const [name, signature, call] of [
      ["signed-overflow", "(value: isize) => isize", "invoke(9007199254740992)"],
      ["signed-underflow", "(value: isize) => isize", "invoke(-9007199254740992)"],
      ["unsigned-negative", "(value: usize) => usize", "invoke(-1)"],
      ["unsigned-fraction-negative", "(value: usize) => usize", "invoke(-0.5)"],
      ["signed-infinity", "(value: isize) => isize", "invoke(1 / 0)"],
      ["signed-nan", "(value: isize) => isize", "invoke(0 / 0)"],
      ["i64-overflow", "(value: i64 | number) => isize", "invoke(9007199254740992)"],
      ["u64-negative", "(value: u64 | number) => usize", "invoke(-1)"],
    ]) {
      mkdirSync(evidenceDirectory, { recursive: true });
      const entry = resolve(evidenceDirectory, `${name}.ts`);
      writeFileSync(entry, `import { foreign, type isize, type usize, type i64, type u64 } from "native:ffi"; const lib = foreign.lib("c"); const invoke = lib.fn<${signature}>("labs"); ${call};`);
      const executable = build(entry, name, arch);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 30000 });
      expect(run.signal, `${name}: ${run.stdout}${run.stderr}`).toBe("SIGABRT");
    }
  }, 120000);

  test.skipIf(process.platform !== "darwin")(`${arch} wide native returns reject numbers outside the exact TS range`, () => {
    for (const [name, returnType, symbol, input] of [
      ["signed-return-overflow", "isize", "strtol", "9007199254740992"],
      ["signed-return-underflow", "isize", "strtol", "-9007199254740992"],
      ["unsigned-return-overflow", "usize", "strtoul", "9007199254740992"],
      ["unsigned-return-max", "usize", "strtoul", "18446744073709551615"],
    ]) {
      const entry = resolve(evidenceDirectory, `${name}.ts`);
      writeFileSync(entry, `import { foreign, type isize, type usize, type ptr, type i32, type utf8 } from "native:ffi"; const lib = foreign.lib("c"); const invoke = lib.fn<(text: utf8, end: ptr, base: i32) => ${returnType}>("${symbol}"); invoke("${input}", 0, 10);`);
      const executable = build(entry, name, arch);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 30000 });
      expect(run.signal, `${name}: ${run.stdout}${run.stderr}`).toBe("SIGABRT");
    }
  }, 120000);
}

test("AAPCS32 rejects full-width FFI integers without a register-pair contract", () => {
  const result = compileToAssembly({ entry: resolve("fixtures/checks/native-ffi/native_ffi_integer_width.ts"), arch: "armv7", platform: "linux", format: "elf" });
  expect(result.success).toBe(false);
  expect(result.diagnostics.some(diagnostic => diagnostic.message.includes("i64/u64 FFI requires a 64-bit ABI"))).toBe(true);
});
