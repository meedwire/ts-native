import { console } from "native:console";
import { describe, it } from "native:test";

class Box {
  value = 1;

  constructor() {}
}

describe("class-constructor-fields", () => {
  it("compiles", () => {
    const box = new Box();
    box.value;
    console.log("CLASS_CONSTRUCTOR_FIELDS_OK");
  });
});
