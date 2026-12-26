import { console } from "native:console";
import { describe, it, expect } from "native:test";

function runWhile(): number {
  let n = 0;
  let sum = 0;
  while (n < 3) {
    sum = sum + n;
    n = n + 1;
  }
  return sum;
}

describe("function-scope-while", () => {
  it("while with local variable inside function", () => {
    expect(runWhile()).toBe(3);
    console.log("FUNCTION_SCOPE_WHILE_DONE");
  });
});
