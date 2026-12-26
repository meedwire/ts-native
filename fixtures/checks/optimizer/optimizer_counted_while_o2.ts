import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("optimizer-o2-counted-while", () => {
  it("optimizes simple counted while loop and keeps final value", () => {
    let i = 0;
    while (i < 1000) {
      i++;
    }
    expect(i).toBe(1000);
    console.log("OPT_O2_COUNTED_WHILE_DONE");
  });
});

