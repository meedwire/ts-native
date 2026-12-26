import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("conditional-ternary", () => {
  it("returns the correct branch value", () => {
    const whenTrue = 1 ? 10 : 20;
    const whenFalse = 0 ? 10 : 20;

    expect(whenTrue).toBe(10);
    expect(whenFalse).toBe(20);

    console.log("CONDITIONAL_TERNARY_DONE");
  });
});
