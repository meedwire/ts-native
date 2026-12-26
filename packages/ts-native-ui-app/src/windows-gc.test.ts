import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

// Windows reaches the collector by a function in C for each name: one that is missing is only seen when an app is linked for it.
test("what the window asks of the collector exists on Windows", () => {
  const compiler = dirname(Bun.resolveSync("@meedwire/ts-native-compiler/package.json", import.meta.dir));
  const gpu = dirname(Bun.resolveSync("@meedwire/ts-native-ui-gpu/package.json", import.meta.dir));
  const forwards = readFileSync(join(compiler, "src/runtime/windows/ntsc_runtime.windows.c"), "utf8");
  const asked = [...readFileSync(join(gpu, "src/quad-gc.ts"), "utf8").matchAll(/"(ntsc_gc_\w+)"/g)].map((one) => one[1]);
  expect(asked.length).toBeGreaterThan(3);
  expect(asked.filter((name) => !new RegExp(`GC_FORWARD\\d\\(${name}\\)`).test(forwards))).toEqual([]);
});
