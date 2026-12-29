import { expect, test } from "bun:test";
import ts from "typescript";
import { resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";
import { collectNativeFfiBindingsFromSources, collectSystemLibraryImports } from "./bindings.ts";

const fixtures = resolve(import.meta.dir, "../../../../../fixtures/checks/native-ffi-windows");

function collect(declaration: string) {
  const source = ts.createSourceFile("windows-ffi.ts", `import { foreign } from "native:ffi";\n${declaration}`, ts.ScriptTarget.Latest, true);
  const checker = ts.createProgram([], {}).getTypeChecker();
  return collectNativeFfiBindingsFromSources([source], checker);
}

function windows(entry: string) {
  return compileToAssembly({ entry: resolve(fixtures, entry), arch: "x86_64", platform: "windows", format: "coff", artifactMode: "shared" });
}

test("foreign.lib accepts a system DLL name, normalizes it and lists the imported symbols", () => {
  const result = collect(`
    const kernel = foreign.lib("Kernel32.dll");
    const ticks = kernel.fn<() => usize>("GetTickCount64");
    const alloc = kernel.fn<(a: ptr, n: usize, t: u32, p: u32) => ptr>("VirtualAlloc");
    const vk = foreign.lib("vulkan-1").fn<(i: ptr, a: ptr, o: ptr) => i32>("vkCreateInstance");
    const libc = foreign.lib("c").fn<(n: usize) => ptr>("malloc");`);
  expect(result.errors).toEqual([]);
  expect(result.functionBindings.get("ticks")!.ffi.libraryName).toBe("kernel32");
  expect([...collectSystemLibraryImports(result)]).toEqual([
    ["kernel32", ["GetTickCount64", "VirtualAlloc"]],
    ["vulkan-1", ["vkCreateInstance"]],
  ]);
});

test("foreign.lib rejects names that are not a plain library name", () => {
  for (const name of ["", "../kernel32", "a b", "k\\\\32", "-lkernel32", "kernel32.so"]) {
    const result = collect(`const lib = foreign.lib(${JSON.stringify(name)}); const f = lib.fn<() => i32>("X");`);
    expect(result.errors.length, name).toBeGreaterThan(0);
  }
});

test("a vtable table binds a literal slot with an explicit signature and a pointer receiver", () => {
  const ok = collect(`
    const com = foreign.table("vtable", { receiver: 0 });
    const enumAdapters = com.fn<(self: ptr, index: u32, out: ptr) => i32>(12);`);
  expect(ok.errors).toEqual([]);
  const binding = ok.functionBindings.get("enumAdapters")!;
  expect(binding.ffi.kind).toBe("table");
  expect(binding.ffi.tableName).toBe("vtable");
  expect(binding.ffi.tableSlot).toBe(12);
  expect(binding.ffi.paramTypes.map((type) => type.kind)).toEqual(["pointer", "integer", "pointer"]);

  for (const declaration of [
    `const com = foreign.table("vtable", { receiver: 0 }); const f = com.fn<(self: ptr) => i32>("Release");`,
    `const com = foreign.table("vtable", { receiver: 0 }); const f = com.fn<(self: ptr) => i32>(-1);`,
    `const com = foreign.table("vtable", { receiver: 0 }); const f = com.fn<(self: ptr) => i32>(1.5);`,
    `const com = foreign.table("vtable", { receiver: 0 }); const f = com.fn<(self: i32) => i32>(2);`,
    `const com = foreign.table("vtable", { receiver: 1 }); const f = com.fn<(self: ptr) => i32>(2);`,
  ]) {
    expect(collect(declaration).errors.length, declaration).toBeGreaterThan(0);
  }
});

test("windows target compiles DLL imports by name and reports them for the link step", () => {
  const result = windows("win_system_library_minimal.ts");
  expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
  expect(result.importLibraries).toEqual({ kernel32: ["GetTickCount64"] });
  expect(result.assembly).toMatch(/call GetTickCount64/);
});

test("a system library that is not a .dll keeps its extension: the print spooler is winspool.drv", () => {
  const result = windows("win_system_library_driver.ts");
  expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
  expect(result.importLibraries).toEqual({ "winspool.drv": ["ClosePrinter"] });
});

test("the full Windows probe reports one import library per DLL and calls COM slots indirectly", () => {
  const result = windows("win_ffi_probe.ts");
  expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
  expect(Object.keys(result.importLibraries ?? {})).toEqual(["dxgi", "kernel32"]);
  expect(result.importLibraries?.dxgi).toEqual(["CreateDXGIFactory1"]);
  expect(result.assembly).toMatch(/call \*%r11/);
  // qsort is CRT: logical "c", never an import library.
  expect(result.importLibraries?.c).toBeUndefined();
});

test("system libraries are refused on every other target", () => {
  const result = compileToAssembly({ entry: resolve(fixtures, "win_system_library_minimal.ts"), arch: "arm64", platform: "darwin", format: "macho" });
  expect(result.success).toBe(false);
  expect(result.diagnostics.some((diagnostic) => diagnostic.message.includes("só existe no alvo windows"))).toBe(true);
});

test("a DLL call without a declared signature and a non-pointer COM receiver do not compile", () => {
  const missing = windows("win_missing_signature.ts");
  expect(missing.success).toBe(false);
  const receiver = windows("win_vtable_receiver_not_pointer.ts");
  expect(receiver.success).toBe(false);
  expect(receiver.diagnostics.some((diagnostic) => diagnostic.message.includes("receptor"))).toBe(true);
});
