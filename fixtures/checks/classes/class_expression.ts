import { console } from "native:console";
import { describe, it } from "native:test";

const Greeter = class {
  static say(): string {
    return "hello";
  }
};

describe("class-expression", () => {
  it("compiles", () => {
    Greeter.say();
    console.log("CLASS_EXPRESSION_OK");
  });
});
