import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("runtime-core-array-literal", () => {
  it("allocates array literal and reads canonical payload/length", () => {
    const values = [10, 20, 12];
    console.log("RUNTIME_CORE_ARRAY_LITERAL", values[1], values.length);
    expect(values[0] + values[2]).toBe(22);
    expect(values.length).toBe(3);
    console.log("RUNTIME_CORE_ARRAY_LITERAL_DONE");
  });
});
