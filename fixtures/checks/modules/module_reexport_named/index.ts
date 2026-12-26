import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { seed, inc } from "./b";

describe("module-reexport-named", () => {
  it("resolves named re-export with from", () => {
    expect(inc(seed)).toBe(42);
    console.log("MODULE_REEXPORT_NAMED_DONE");
  });
});

