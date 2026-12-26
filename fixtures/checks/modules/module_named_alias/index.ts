import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { base as seed, sum as add } from "./math";

describe("module-named-alias", () => {
  it("resolves named aliases from local modules", () => {
    expect(add(seed, 2)).toBe(42);
    console.log("MODULE_NAMED_ALIAS_DONE");
  });
});
