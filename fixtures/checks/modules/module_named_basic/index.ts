import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { base, sum } from "./math";

describe("module-named-basic", () => {
  it("resolves named imports across local modules", () => {
    expect(sum(base, 2)).toBe(42);
    console.log("MODULE_NAMED_BASIC_DONE");
  });
});
