import { console } from "native:console";
import { describe, it, expect } from "native:test";

function assertInt32Metamorphic(x: number): void {
  const int32 = x | 0;
  expect(int32).toBe((int32 | 0));
  expect(x ^ 0).toBe(int32);
  expect(x & -1).toBe(int32);
  expect(x >>> 0).toBe(int32 >>> 0);
}

describe("number-bitwise-metamorphic-contract", () => {
  it("preserves core ToInt32 and ToUint32 metamorphic relations", () => {
    assertInt32Metamorphic(0.815 * 1000);
    assertInt32Metamorphic(-0.261 * 1000);
    assertInt32Metamorphic(139.429 * 1000);
    assertInt32Metamorphic(72.125 * 1000);
    assertInt32Metamorphic(2147483648.9);
    assertInt32Metamorphic(-2147483649.9);

    expect(1 << 33).toBe(2);
    expect(1024 >> 40).toBe(4);
    console.log("NUMBER_BITWISE_METAMORPHIC_DONE");
  });
});
