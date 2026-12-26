import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("value-core-string", () => {
  it("uses canonical string refs for concat and template output", () => {
    const who = "runtime";
    const concat = "hello " + who;
    const tpl = `${concat}!`;

    expect(concat === "hello runtime").toBe(true);
    expect(tpl === "hello runtime!").toBe(true);
    console.log("VALUE_CORE_STRING_RUNTIME", tpl);
  });
});
