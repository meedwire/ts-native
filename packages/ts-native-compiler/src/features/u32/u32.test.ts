import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";

test("native:u32 resolves aliased imports without rewriting a shadowed object", () => {
  const entry = resolve("fixtures/checks/native-abi/u32_arithmetic.ts");
  const compiled = compileToAssembly({ entry, arch: "arm64", platform: "darwin", format: "macho" });
  expect(compiled.success).toBe(true);
  expect(compiled.assembly).toContain("_hotCore:");
  expect(compiled.assembly).toContain("_shadow:");
  expect(compiled.assembly).not.toContain("__ntsc_u32_add_native");
});
