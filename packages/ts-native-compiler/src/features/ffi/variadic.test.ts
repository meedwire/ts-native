import { expect, test } from "bun:test";
import ts from "typescript";
import { resolve } from "node:path";
import { collectNativeFfiBindingsFromSources } from "./bindings.ts";
import { compileToAssembly } from "../../index.ts";

function collect(signature: string, options: string) {
  const source = ts.createSourceFile("variadic.ts", `import { foreign } from "native:ffi"; const lib = foreign.lib("c"); const invoke = lib.fn<${signature}>("fcntl", ${options});`, ts.ScriptTarget.Latest, true);
  return collectNativeFfiBindingsFromSources([source], ts.createProgram([], {}).getTypeChecker());
}

test("variadic binding records the fixed prefix and rejects unsupported signatures", () => {
  const valid = collect("(fd: i32, command: i32, flags: i32) => i32", "{ variadicFixedArity: 2 }");
  expect(valid.errors).toEqual([]);
  expect(valid.functionBindings.get("invoke")!.ffi.variadicFixedArity).toBe(2);
  for (const [signature, options] of [
    ["(fd: i32) => i32", "{ variadicFixedArity: 0 }"],
    ["(fd: i32) => i32", "{ variadicFixedArity: 2 }"],
    ["(fd: i32, value: f64) => i32", "{ variadicFixedArity: 1 }"],
    ["(fd: i32) => i32", "{ variadicFixedArity: 1.5 }"],
    ["(fd: i32) => i32", "{ variadicFixedArity: value }"],
    ["(fd: i32) => i32", "{ variadicFixedArity: 1, other: 2 }"],
  ]) {
    expect(collect(signature, options).errors.length).toBeGreaterThan(0);
  }
});

test("variadic codegen obeys Apple ARM64 stack tails and AMD64 AL", () => {
  const entry = resolve("fixtures/checks/native-ffi/native_ffi_variadic.ts");
  const arm = compileToAssembly({ entry, arch: "arm64", platform: "darwin", format: "macho" });
  expect(arm.success, arm.diagnostics.map((d) => d.message).join("\n")).toBe(true);
  const armCall = arm.assembly.slice(0, arm.assembly.indexOf("bl _snprintf"));
  expect(armCall.slice(-1400)).toMatch(/str \w+, \[sp, #0\]/);
  expect(armCall.slice(-1400)).toMatch(/str \w+, \[sp, #8\]/);
  const x64 = compileToAssembly({ entry, arch: "x86_64", platform: "linux", format: "elf" });
  expect(x64.success, x64.diagnostics.map((d) => d.message).join("\n")).toBe(true);
  expect(x64.assembly).toMatch(/movq \$0, %rax\n\s*call snprintf/);
  // AAPCS32 passes variadic integers like fixed ones: r0-r3, then the stack.
  const armv7 = compileToAssembly({ entry, arch: "armv7", platform: "linux", format: "elf" });
  expect(armv7.success, armv7.diagnostics.map((d) => d.message).join("\n")).toBe(true);
  expect(armv7.assembly).toContain("bl snprintf");
  const windows = compileToAssembly({ entry, arch: "x86_64", platform: "windows", format: "coff", artifactMode: "shared" } as never);
  expect(windows.success).toBe(false);
  expect(windows.diagnostics.some((d) => d.message.includes("integer variadic FFI"))).toBe(true);
});
