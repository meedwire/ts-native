import { console } from "native:console";
import { describe, it, expect } from "native:test";

function numberValue(value: number): number { return value; }

describe("logical-short-circuit", () => {
  it("respects short-circuit and returns operand values", () => {
    let calls = 0;

    const andShort = numberValue(0) && (calls = calls + 1);
    expect(calls).toBe(0);
    expect(andShort).toBe(0);

    calls = 0;
    const orShort = numberValue(1) || (calls = calls + 1);
    expect(calls).toBe(0);
    expect(orShort).toBe(1);

    const andValue = numberValue(2) && 5;
    const orValue = numberValue(0) || 7;
    expect(andValue).toBe(5);
    expect(orValue).toBe(7);

    console.log("LOGICAL_SHORT_CIRCUIT_DONE");
  });
});
