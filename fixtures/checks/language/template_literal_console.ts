import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("template-literal-console", () => {
  it("renders interpolated values in console output", () => {
    const value = 42;
    const ok = true;
    console.log(`TPL value=${value} ok=${ok}`);
    expect(value).toBe(42);
    expect(ok).toBe(true);
    console.log("TEMPLATE_LITERAL_DONE");
  });
});
