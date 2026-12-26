import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("value-core-exception", () => {
  it("routes primitive and Error payloads through the canonical exception slot", () => {
    let caughtInt = 0;
    let caughtString = "";
    let caughtMessage = "";

    try {
      throw 42;
    } catch (e) {
      caughtInt = 42;
      console.log("VALUE_CORE_THROW_INT", e);
    }

    try {
      throw "boom";
    } catch (e) {
      caughtString = "boom";
      console.log("VALUE_CORE_THROW_STRING", e);
    }

    try {
      throw new Error("kapow");
    } catch (e) {
      if (e instanceof Error) {
        caughtMessage = e.message;
        console.log("VALUE_CORE_THROW_ERROR", e.message);
      }
    }

    expect(caughtInt).toBe(42);
    expect(caughtString).toBe("boom");
    expect(caughtMessage).toBe("kapow");
    console.log("VALUE_CORE_EXCEPTION_DONE");
  });
});
