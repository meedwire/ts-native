import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";

test("public string helper aliases enable the closure trap without source throw", () => {
  const result = compileToAssembly({ entry: resolve("fixtures/checks/native-string/native_string_public_alias_no_throw.ts"), arch: "arm64", platform: "darwin", format: "macho" });
  expect(result.success).toBe(true);
  expect(result.assembly).toContain("bl _ntsc_trap_not_function");
  expect(result.assembly).toContain(".globl _ntsc_trap_not_function");
});

test("string helper imports retain namespace/default/private and type-only activation guards", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-string-import-"));
  try {
    for (const source of [
      'import * as strings from "native:string"; strings.stringLength("x");',
      'import strings from "native:string"; strings("x");',
      'import { __ntsc_string_length_native } from "native:string";',
      'import type { stringLength } from "native:string"; "x".charAt(0);',
    ]) {
      const entry = join(directory, "entry.ts");
      writeFileSync(entry, source);
      const result = compileToAssembly({ entry });
      expect(result.success).toBe(false);
      expect(result.diagnostics.some((d) => d.message.includes("native:string"))).toBe(true);
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
