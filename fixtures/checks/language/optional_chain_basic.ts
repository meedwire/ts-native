import { console } from "native:console";
import { describe, it, expect } from "native:test";

function readOptional(value: { a: number } | null): number | undefined {
  return value?.a;
}

describe("optional-chain-basic", () => {
  it("returns property when object exists and undefined sentinel for nullish", () => {
    const obj = { a: 5 };
    const value = readOptional(obj);
    const missing = readOptional(null);

    expect(value).toBe(5);
    expect(missing).toBe(undefined);

    console.log("OPTIONAL_CHAIN_BASIC_DONE");
  });
});
