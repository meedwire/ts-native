import { console } from "native:console";
import { describe, it, expect } from "native:test";
import * as math from "./math";

describe("module-namespace", () => {
  it("resolves namespace import object", () => {
    expect(math.sum(math.base, 2)).toBe(42);
    console.log("MODULE_NAMESPACE_DONE");
  });
});

