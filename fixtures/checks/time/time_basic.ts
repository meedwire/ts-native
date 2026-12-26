import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { nowMs } from "native:time";

describe("time-basic", () => {
  it("supports nowMs primitive", () => {
    const now = nowMs();
    expect(now > 0).toBe(true);
    console.log("TIME_BASIC_DONE");
  });
});
