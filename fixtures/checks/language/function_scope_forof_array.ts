import { console } from "native:console";
import { describe, it, expect } from "native:test";

function runForOfArray(): number {
  const arr = [10, 20];
  let sum = 0;
  for (const item of arr) {
    sum = sum + item;
    console.log("FUNCTION_SCOPE_FOROF_ITEM", item);
  }
  return sum;
}

describe("function-scope-forof", () => {
  it("for...of over local array inside function", () => {
    expect(runForOfArray()).toBe(30);
    console.log("FUNCTION_SCOPE_FOROF_DONE");
  });
});
