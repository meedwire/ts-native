import { console } from "native:console";
import { describe, it } from "native:test";

class Counter {
  static next = 1;

  static bump(): number {
    return Counter.next++;
  }
}

describe("class-static-members", () => {
  it("compiles", () => {
    Counter.bump();
    console.log("CLASS_STATIC_MEMBERS_OK");
  });
});
