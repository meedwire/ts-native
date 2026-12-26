import { console } from "native:console";
import { describe, it, expect } from "native:test";

function dynamic(value: unknown): unknown { return value; }

describe("value-core-logic", () => {
  it("returns operand values for && and ||", () => {
    const a = dynamic(0) && 99;
    const b = dynamic(7) && 9;
    const c = dynamic(0) || 5;
    const d = dynamic("") || "fallback";
    const e = dynamic("ok") && "done";

    expect(a).toBe(0);
    expect(b).toBe(9);
    expect(c).toBe(5);
    expect(d).toBe("fallback");
    expect(e).toBe("done");
    console.log("VALUE_CORE_LOGIC_DONE");
  });
});
