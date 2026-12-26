import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("bitwise-int32-semantics", () => {
  it("matches JS ToInt32/ToUint32 behavior", () => {
    const coerced = 2147483648 | 0;
    const ushrValue = -1 >>> 1;
    const ushrZero = -1 >>> 0;
    const sarPos = 5 >> 1;
    const sarNeg = -8 >> 1;
    const shl = 1 << 31;
    const band = 5 & 3;
    const bor = 5 | 3;
    const bxor = 5 ^ 3;
    const bnot = ~1;

    expect(coerced).toBe(-2147483648);
    expect(ushrValue).toBe(2147483647);
    expect(ushrZero).toBe(4294967295);
    expect(sarPos).toBe(2);
    expect(sarNeg).toBe(-4);
    expect(shl).toBe(-2147483648);
    expect(band).toBe(1);
    expect(bor).toBe(7);
    expect(bxor).toBe(6);
    expect(bnot).toBe(-2);

    console.log("BITWISE_INT32_SEMANTICS_DONE");
  });
});
