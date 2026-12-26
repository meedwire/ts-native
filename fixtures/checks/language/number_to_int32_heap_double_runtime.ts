import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("number-to-int32-heap-double-runtime", () => {
  it("applies ToInt32 to fractional heap numbers", () => {
    expect((0.815 * 1000) | 0).toBe(815);
    expect((-0.261 * 1000) | 0).toBe(-261);
    expect((139.429 * 1000) | 0).toBe(139429);
    expect((72.125 * 1000) | 0).toBe(72125);
    expect(2147483648.9 | 0).toBe(-2147483648);
    expect((-2147483649.9) | 0).toBe(2147483647);
    // From 2^63 on, still modulo 2^32.
    const [large = 0, power = 0, huge = 0] = [1e20, 2 ** 63, 1e300];
    expect(large | 0).toBe(1661992960);
    expect(-large | 0).toBe(-1661992960);
    expect(-large >>> 0).toBe(2632974336);
    expect(power | 0).toBe(0);
    expect(huge | 0).toBe(0);
    console.log("NUMBER_TO_INT32_HEAP_DOUBLE_DONE");
  });
});
