import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { compileToAssembly } from "../index.ts";

for (const arch of ["arm64", "x86_64"] as const) {
  test(`${arch}: optional undefined comparison stays on the typed field path`, () => {
    const result = compileToAssembly({
      entry: resolve("fixtures/checks/language/optional_field_explicit_undefined.ts"),
      arch,
      platform: "darwin",
      format: "macho",
    });
    expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
    const start = result.assembly.indexOf("_isUndefined:");
    const end = result.assembly.indexOf(".globl ", start + 1);
    const body = result.assembly.slice(start, end);
    expect(start).toBeGreaterThan(0);
    expect(body).toContain("typed_field_present");
    expect(body).toContain("typed_field_done");
    expect(body).toMatch(arch === "arm64" ? /ldr\s+\w+, \[\w+, #40\]/ : /movq\s+40\(%\w+\), %\w+/);
    // An object of another shape is read by name, apart (KNOWN_ISSUES §178); the path of the right shape calls nothing.
    const fast = body.slice(body.search(/typed_field_shape_ok_\d+:/), body.search(/typed_field_shape_done_\d+:/));
    expect(fast).toContain("typed_field_done");
    expect(fast).not.toMatch(/\b(?:bl|callq?)\s+_/);
  });
}
