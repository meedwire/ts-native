import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "../index.ts";
import { createArm64Backend } from "./arm64.ts";
import { createX86_64Backend } from "./x86_64.ts";
import { finalizeX86ElfAssembly } from "./elf.ts";

test("x86 ELF symbol serialization preserves strings, private labels, and comments", () => {
  const source = finalizeX86ElfAssembly(`.globl _Java_example_probe
_Java_example_probe:
call _strlen
.quad __ntsc_shared_ctor
.asciz "_strlen and \\"_main\\""
# _main must stay in this comment
.globl _internal
_internal:
`, true);
  expect(source).toContain(".globl Java_example_probe");
  expect(source).not.toContain(".hidden Java_example_probe");
  expect(source).toContain(".hidden internal");
  expect(source).toContain("call strlen");
  expect(source).toContain(".quad __ntsc_shared_ctor");
  expect(source).toContain('.asciz "_strlen and \\"_main\\""');
  expect(source).toContain("# _main must stay in this comment");
});

test("x86 Android shared output assembles ELF with constructor and no Darwin sections", () => {
  const asm = build({ arch: "x86_64", platform: "android", format: "elf", artifactMode: "shared" });
  asm.movImm(asm.returnReg, 0);
  asm.ret();
  const source = asm.emit();
  expect(source).toContain('.section .init_array,"aw"');
  expect(source).toContain(".hidden main");
  expect(source).not.toContain("__TEXT");
  expect(source).not.toContain("__DATA");
  expect(source).not.toContain("syscall");
  const directory = mkdtempSync(join(tmpdir(), "ntsc-elf-"));
  try {
    const assembly = join(directory, "module.s");
    const object = join(directory, "module.o");
    writeFileSync(assembly, source);
    const result = Bun.spawnSync(["clang", "-target", "x86_64-linux-android24", "-c", assembly, "-o", object]);
    expect(new TextDecoder().decode(result.stderr)).toBe("");
    expect(result.exitCode).toBe(0);
    const bytes = readFileSync(object);
    expect(bytes.subarray(0, 4).toString("hex")).toBe("7f454c46");
    expect(bytes.readUInt16LE(18)).toBe(62);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});


test("x86 ELF numeric/performance helpers use target sections and POSIX clock", () => {
  const backend = createX86_64Backend({ platform: "android", format: "elf", artifactMode: "shared" });
  const lines: string[] = [];
  backend.emitRuntimeNumberHelpers(lines);
  backend.emitRuntimePerformanceHelpers(lines);
  const source = finalizeX86ElfAssembly(lines.join("\n"));
  expect(source).toContain(".section .rodata");
  expect(source).toContain(".section .bss");
  expect(source).toContain("call clock_gettime");
  expect(source).not.toContain("clock_gettime_nsec_np");
  expect(source).not.toContain("__TEXT");
  expect(source).not.toContain("__DATA");
});


test("arm64 Linux performance helpers use POSIX clock_gettime, never the Darwin-only nsec_np", () => {
  const backend = createArm64Backend({ platform: "linux", format: "elf", artifactMode: "executable" });
  const lines: string[] = [];
  backend.emitRuntimePerformanceHelpers(lines);
  const source = lines.join("\n");
  expect(source).toContain("clock_gettime");
  expect(source).not.toContain("clock_gettime_nsec_np");
});


test("an x86_64 Linux program leaves `_start` to the libc and asks it only for what musl has", () => {
  const backend = createX86_64Backend({ platform: "linux", format: "elf", artifactMode: "executable" });
  const lines = [backend.entryWrapper()];
  backend.emitRuntimeNumberHelpers(lines);
  const source = finalizeX86ElfAssembly(lines.join("\n"));
  expect(source).toContain(".globl main\nmain:");
  expect(source).not.toContain("_start");
  expect(source).toContain("call snprintf\n");
  expect(source).not.toContain("snprintf_chk");
});


test("a Linux program ends with all its threads and the code that main returns", () => {
  const source = createArm64Backend({ platform: "linux", format: "elf", artifactMode: "executable" }).entryWrapper();
  expect(source).toContain("bl main\n  mov x8, #94\n  svc #0");
});

test("ARM64 ELF constructor calls a hidden module-local main", () => {
  const backend = createArm64Backend({ platform: "android", format: "elf", artifactMode: "shared" });
  expect(backend.entryWrapper()).toContain(".globl main\n.hidden main\nmain:");
});
