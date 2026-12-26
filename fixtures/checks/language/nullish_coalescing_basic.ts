import { console } from "native:console";
import { describe, it, expect } from "native:test";

function dynamic(value: unknown): unknown { return value; }

describe("nullish-coalescing-basic", () => {
  it("handles deterministic nullish and non-nullish cases", () => {
    const literalZero = dynamic(0) ?? 7;
    const literalFalse = dynamic(false) ?? 7;
    const fromNull = dynamic(null) ?? 7;
    const fromUndefined = dynamic(undefined) ?? 7;
    const numberVar = 0;
    const fromNumberVar = numberVar ?? 9;

    expect(literalZero).toBe(0);
    expect(literalFalse).toBe(false);
    expect(fromNull).toBe(7);
    expect(fromUndefined).toBe(7);
    expect(fromNumberVar).toBe(0);

    console.log("NULLISH_COALESCING_BASIC_DONE");
  });
});
