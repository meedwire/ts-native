import { console } from "native:console";
import { describe, it } from "native:test";

class Capsule {
  public open = 1;
  protected middle = 2;
  private secret = 3;
}

describe("class-visibility", () => {
  it("compiles", () => {
    const capsule = new Capsule();
    capsule.open;
    console.log("CLASS_VISIBILITY_OK");
  });
});
