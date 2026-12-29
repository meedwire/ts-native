import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";

test("wording an error does not weave the typed arrays into a program that has none", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-errors-")), entry = join(directory, "abort.ts");
  try {
    writeFileSync(entry, "const controller = new AbortController();\ncontroller.abort();\n");
    const result = compileToAssembly({ entry, arch: "arm64", platform: "darwin", format: "macho" });
    expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
    expect(result.assembly?.includes("AbortController")).toBe(true);
    expect(result.assembly?.includes("TypedArray")).toBe(false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
