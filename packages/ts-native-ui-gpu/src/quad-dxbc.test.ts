import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { DXBC_MODULES, dxbcSource, dxbcWords } from "../../../scripts/generate/gen-quad-dxbc.ts";

test("the DXBC in the library was compiled from the shader: bun scripts/generate/gen-quad-dxbc.ts, with a Windows", () => {
  for (const { code, name, file } of DXBC_MODULES) {
    const words = dxbcWords(file);
    // "DXBC", as every one of them starts.
    for (const text of words.values()) expect(text.startsWith("RFhCQ")).toBe(true);
    expect(readFileSync(file, "utf8") === dxbcSource(code, name, words)).toBe(true);
  }
});
