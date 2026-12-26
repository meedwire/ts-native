import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("exception-console-safe", () => {
  it("logs catch payload paths without crashing", () => {
    try {
      throw "string-payload";
    } catch (e) {
      console.log("SAFE_THROW_STRING", e);
    }

    try {
      throw new Error("boom");
    } catch (e) {
      console.log("SAFE_THROW_ERROR_RAW", e);
      if (e instanceof Error) {
        console.log("SAFE_THROW_ERROR_MSG", e.message);
      } else {
        throw e;
      }
    }

    try {
      throw 42;
    } catch (e) {
      console.log("SAFE_THROW_NUMBER", e);
    }

    expect(1).toBe(1);
    console.log("EXCEPTION_CONSOLE_SAFE_DONE");
  });
});
