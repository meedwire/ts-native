import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("runtime-core-closure-call", () => {
  it("calls canonical closure object with captured environment", () => {
    const base = 40;
    const add = (delta: number) => base + delta;
    expect(add(2)).toBe(42);
    console.log("RUNTIME_CORE_CLOSURE_CALL_DONE");
  });
});
