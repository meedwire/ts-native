import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { FILTER_SPIRV_FILE, QUAD_SPIRV_FILE, filterSpirvSource, quadSpirvSource } from "../../../scripts/generate/gen-quad-spirv.ts";

test("the SPIR-V in the library is that of the shader: bun scripts/generate/gen-quad-spirv.ts", () => {
  expect(readFileSync(QUAD_SPIRV_FILE, "utf8") === quadSpirvSource()).toBe(true);
  expect(readFileSync(FILTER_SPIRV_FILE, "utf8") === filterSpirvSource()).toBe(true);
});
