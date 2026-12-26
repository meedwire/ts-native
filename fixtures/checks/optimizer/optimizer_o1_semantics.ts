import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("optimizer-o1-semantics", () => {
  it("preserves deterministic arithmetic/control-flow semantics", () => {
    const a = 10;
    const b = 20;
    const c = (a + b) * 2;
    const ok = c === 60 ? 1 : 0;
    expect(ok).toBe(1);
    console.log("OPT_O1_SEMANTICS_DONE");
  });
});

