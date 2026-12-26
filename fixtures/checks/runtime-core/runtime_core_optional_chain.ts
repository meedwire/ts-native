import { console } from "native:console";
import { describe, it, expect } from "native:test";

function readOptional(maybe: { value: number } | null): number | undefined {
  return maybe?.value;
}

describe("runtime-core-optional-chain", () => {
  it("reads canonical object via optional chain and returns undefined canônico para nullish", () => {
    const live = { value: 42 };
    expect(readOptional(live)).toBe(42);
    console.log("RUNTIME_CORE_OPTIONAL_CHAIN_NULLISH", readOptional(null));
    console.log("RUNTIME_CORE_OPTIONAL_CHAIN_DONE");
  });
});
