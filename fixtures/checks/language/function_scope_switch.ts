import { console } from "native:console";
import { describe, it, expect } from "native:test";

function runSwitch(op: number): number {
  let matched = 0;
  switch (op) {
    case 1:
      matched = 1;
      break;
    case 2:
      matched = 2;
      break;
    default:
      matched = -1;
      break;
  }
  return matched;
}

describe("function-scope-switch", () => {
  it("switch inside function", () => {
    expect(runSwitch(1)).toBe(1);
    expect(runSwitch(2)).toBe(2);
    expect(runSwitch(9)).toBe(-1);
    console.log("FUNCTION_SCOPE_SWITCH_DONE");
  });
});
