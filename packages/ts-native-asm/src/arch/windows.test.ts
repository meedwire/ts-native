import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "../index.ts";
import { clearRegisteredExportedSymbolPrefixes, registerExportedSymbolPrefix } from "../exported-symbols.ts";
import { emitWindowsHostCall, finalizeWindowsAssembly } from "./windows.ts";

describe("Windows COFF private ABI", () => {
  test("keeps local call labels intact and assembles a real AMD64 COFF object", () => {
    const asm = build({ arch: "x86_64", platform: "windows", format: "coff", artifactMode: "shared" });
    asm.call(".L_callee");
    asm.ret();
    asm.emitLabel(".L_callee");
    asm.movImm(asm.returnReg, 42);
    asm.ret();
    const source = asm.emit();
    expect(source).toContain("call .L_callee");
    expect(source).not.toContain("_.L_callee");
    expect(source).not.toContain("syscall");
    const directory = mkdtempSync(join(tmpdir(), "ntsc-coff-"));
    try {
      const assembly = join(directory, "module.s");
      const object = join(directory, "module.obj");
      writeFileSync(assembly, source);
      const result = Bun.spawnSync(["clang", "-target", "x86_64-w64-windows-gnu", "-c", assembly, "-o", object]);
      expect(new TextDecoder().decode(result.stderr)).toBe("");
      expect(result.exitCode).toBe(0);
      expect(readFileSync(object).readUInt16LE(0)).toBe(0x8664);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("rejects incompatible object formats and unsupported sections", () => {
    expect(() => build({ arch: "x86_64", platform: "windows", format: "elf", artifactMode: "shared" })).toThrow("shared COFF");
    expect(() => build({ arch: "arm64", platform: "windows", format: "coff", artifactMode: "shared" })).toThrow("only the x86_64");
    expect(() => finalizeWindowsAssembly(".section __DATA,__unsupported")).toThrow("unsupported object section");
  });

  test("outgoing Microsoft x64 calls realign the stack: generated call sites are not 16-byte aligned", () => {
    // Evidence: a Windows DLL faulted in ucrtbase `__stdio_common_vsprintf` (aligned `movdqa`) because pending
    // temporaries pushed by generated code left the call site 8 bytes off.
    const lines = emitWindowsHostCall(".L_call", "VirtualAlloc", ["integer", "integer", "integer", "integer"]);
    const frame = lines.findIndex((line) => line.startsWith("subq $") && line.endsWith(", %rsp"));
    expect(frame).toBeGreaterThan(0);
    expect(lines[frame + 1]).toBe("andq $-16, %rsp");
  });

  test("a registered public prefix gets a Microsoft x64 export entry; other functions stay private", () => {
    registerExportedSymbolPrefix("probehost_");
    try {
      const asm = build({ arch: "x86_64", platform: "windows", format: "coff", artifactMode: "shared" });
      asm.emitPublicHostEntry("probehost_frame", 3);
      asm.emitPublicHostEntry("internal_helper", 3);
      const source = asm.emit();
      expect(source).toContain("-export:probehost_frame");
      expect(source).toContain("call _probehost_frame");
      expect(source).not.toContain("internal_helper");
    } finally {
      clearRegisteredExportedSymbolPrefixes();
    }
  });
});
