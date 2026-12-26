import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("number-to-uint32-heap-double-runtime", () => {
  it("applies ToUint32 to fractional heap numbers", () => {
    expect((-0.261 * 1000) >>> 0).toBe(4294967035);
    expect((139.429 * 1000) >>> 0).toBe(139429);
    expect((4294967296 + 3.9) >>> 0).toBe(3);
    expect((-1.1) >>> 0).toBe(4294967295);
    console.log("NUMBER_TO_UINT32_HEAP_DOUBLE_DONE");
  });
});
