import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("expect-suite", () => {
  it("fail", () => {
    expect(30).toBe(31);
    console.log("EXPECT_FAIL_DONE");
  });

  it("after-fail", () => {
    console.log("EXPECT_AFTER_FAIL_DONE");
  });
});
