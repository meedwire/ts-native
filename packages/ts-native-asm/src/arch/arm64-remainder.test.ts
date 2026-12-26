import { expect, test } from "bun:test";
import { createArm64Backend } from "./arm64.ts";

test("ARM64 handles safe positive divisors before the floating point remainder frame", () => {
  const backend = createArm64Backend({ platform: "android", format: "elf", artifactMode: "shared" });
  const lines: string[] = [];
  backend.emitRuntimeNumberHelpers(lines);
  const start = lines.findIndex(line => line.endsWith("ntsc_number_mod_runtime:"));
  expect(start).toBeGreaterThanOrEqual(0);
  const frame = lines.findIndex((line, index) => index > start && line.startsWith("stp x29, x30"));
  expect(frame).toBeGreaterThan(start);
  const fast = lines.slice(start + 1, frame).join("\n");
  expect(fast).toContain("udiv ");
  expect(fast).toContain("msub ");
  expect(fast).toContain("ret\nL_ntsc_number_mod_f64:");
  expect(fast).not.toContain("bl ");
  expect(fast.indexOf("cbz x10, L_ntsc_number_mod_f64")).toBeGreaterThan(0);
  expect(fast).toContain("tst x11, #7");
  expect(fast).toContain("lsr x11, x11, #56");
});
