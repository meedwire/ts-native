import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("expect-suite", () => {
  it("pass", () => {
    expect(30).toBe(30);
    console.log("EXPECT_PASS_DONE");
  });
});
