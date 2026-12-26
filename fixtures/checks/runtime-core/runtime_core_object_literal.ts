import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("runtime-core-object-literal", () => {
  it("allocates object literal and reads canonical slots", () => {
    const point = { x: 20, y: 22 };
    console.log("RUNTIME_CORE_OBJECT_LITERAL", point.x, point.y);
    expect(point.x + point.y).toBe(42);
    console.log("RUNTIME_CORE_OBJECT_LITERAL_DONE");
  });
});
