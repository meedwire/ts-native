import { console } from "native:console";
import { describe, it, expect } from "native:test";

function runForInObject(): number {
  const obj = { a: 1, b: 2 };
  let count = 0;
  for (const key in obj) {
    count = count + 1;
    console.log("FUNCTION_SCOPE_FORIN_KEY", key);
  }
  return count;
}

describe("function-scope-forin", () => {
  it("for...in over local object inside function", () => {
    expect(runForInObject()).toBe(2);
    console.log("FUNCTION_SCOPE_FORIN_DONE");
  });
});
