import { console } from "native:console";
import { describe, it } from "native:test";

class Greeter {
  greet(): string {
    return "hello";
  }
}

describe("class-basic", () => {
  it("compiles", () => {
    const greeter = new Greeter();
    greeter.greet();
    console.log("CLASS_BASIC_OK");
  });
});
