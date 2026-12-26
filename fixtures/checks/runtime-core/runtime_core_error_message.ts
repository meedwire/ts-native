import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("runtime-core-error-message", () => {
  it("uses canonical Error object for local and thrown message access", () => {
    const err = new Error("boom");
    console.log("RUNTIME_CORE_ERROR_MESSAGE_LOCAL", err.message);

    try {
      throw new Error("boom");
    } catch (e) {
      if (e instanceof Error) {
        console.log("RUNTIME_CORE_ERROR_MESSAGE_CATCH", e.message);
      } else {
        throw e;
      }
    }

    expect(1).toBe(1);
    console.log("RUNTIME_CORE_ERROR_MESSAGE_DONE");
  });
});
