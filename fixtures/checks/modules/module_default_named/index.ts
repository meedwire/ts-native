import { console } from "native:console";
import { describe, it, expect } from "native:test";
import sum from "./math";

describe("module-default-named", () => {
  it("resolves default import/export for named function", () => {
    expect(sum(40, 2)).toBe(42);
    console.log("MODULE_DEFAULT_NAMED_DONE");
  });
});

