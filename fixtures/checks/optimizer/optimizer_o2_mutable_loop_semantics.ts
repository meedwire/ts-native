import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("optimizer-o2-mutable-loop-semantics", () => {
  it("preserves loop semantics when loop body mutates local state", () => {
    const LIMIT = 1000;
    let state = 1;
    let acc = 0;

    for (let i = 0; i < LIMIT; i++) {
      state = state + 3;
      acc = acc + state;
      if (i % 64 === 0) {
        acc = acc - 7;
      }
    }

    expect(state).toBe(3001);
    expect(acc).toBe(1502388);
    console.log("OPT_O2_MUTABLE_LOOP_SEMANTICS_DONE");
  });
});
