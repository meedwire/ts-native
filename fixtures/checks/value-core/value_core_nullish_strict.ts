import { console } from "native:console";
import { describe, it, expect } from "native:test";

function dynamic(value: unknown): unknown { return value; }

describe("value-core-nullish", () => {
  it("distinguishes 0/false from nullish values", () => {
    const a = dynamic(0) ?? 1;
    const b = dynamic(false) ?? true;
    const c = dynamic(null) ?? 7;
    let undef: number | undefined = undefined;
    const d = undef ?? 9;

    expect(a).toBe(0);
    expect(b).toBe(false);
    expect(c).toBe(7);
    expect(d).toBe(9);
    console.log("VALUE_CORE_NULLISH_DONE");
  });
});
