import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { answer, plus } from "./math";

describe("module-export-alias", () => {
  it("consumes aliases exported via export { local as exposed }", () => {
    expect(plus(answer, 2)).toBe(42);
    console.log("MODULE_EXPORT_ALIAS_DONE");
  });
});
