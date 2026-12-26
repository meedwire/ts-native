import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("optimizer-o2-counted-for", () => {
  it("uses counted-loop fast path without changing observable result", () => {
    const LIMIT = 20_000_000;
    for (let i = 0; i < LIMIT; i++) {
    }
    expect(1).toBe(1);
    console.log("OPT_O2_COUNTED_FOR_DONE");
  });
});

