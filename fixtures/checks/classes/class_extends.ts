import { console } from "native:console";
import { describe, it } from "native:test";

class Base {
  static value = 1;
}

class Child extends Base {}

describe("class-extends", () => {
  it("compiles", () => {
    Child.value;
    console.log("CLASS_EXTENDS_OK");
  });
});
