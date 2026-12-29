import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createToolchain } from "./toolchain";
import { writeWindowsImportLibraries } from "./windows";

const hasZig = spawnSync("zig", ["version"], { encoding: "utf8" }).status === 0;

test("writes one import library per DLL, even a DLL zig does not ship (vulkan-1)", () => {
  if (!hasZig) return;
  const directory = mkdtempSync(join(tmpdir(), "win-import-"));
  try {
    const kit = createToolchain(directory);
    const libraries = writeWindowsImportLibraries(
      kit,
      { kernel32: ["GetTickCount64", "VirtualAlloc"], "vulkan-1": ["vkCreateInstance"], "winspool.drv": ["ClosePrinter"], empty: [] },
      directory,
    );
    expect(libraries.map((path) => path.slice(directory.length + 1))).toEqual(["kernel32.import.lib", "vulkan-1.import.lib", "winspool.drv.import.lib"]);
    const archive = readFileSync(libraries[1]!);
    expect(archive.subarray(0, 8).toString("latin1")).toBe("!<arch>\n");
    // O membro de importacao nomeia a DLL e o simbolo (nome por nome, sem ordinal).
    expect(archive.toString("latin1")).toContain("vulkan-1.dll");
    expect(archive.toString("latin1")).toContain("vkCreateInstance");
    // A que não é .dll entra com a extensão dela: "winspool.drv.dll" não existe, e o programa não abriria.
    const spooler = readFileSync(libraries[2]!).toString("latin1");
    expect(spooler).toContain("winspool.drv");
    expect(spooler).not.toContain("winspool.drv.dll");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("no DLL means no import library and no zig invocation", () => {
  const directory = mkdtempSync(join(tmpdir(), "win-import-none-"));
  try {
    expect(writeWindowsImportLibraries(createToolchain(directory), undefined, directory)).toEqual([]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
