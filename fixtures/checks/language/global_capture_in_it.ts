import { console } from "native:console";
import { describe, it, expect } from "native:test";

const base = 40;

function sum(a: number, b: number): number {
  return a + b;
}

describe("global-capture-in-it", () => {
  it("keeps global declaration when referenced inside callback", () => {
    expect(sum(base, 2)).toBe(42);
    console.log("GLOBAL_CAPTURE_IN_IT_DONE");
  });
});
