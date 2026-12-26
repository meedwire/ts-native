import { console } from "native:console";
import { describe, it, expect } from "native:test";

function verifyMarker(value: string): void {
  expect(value === "import").toBe(true);
  expect(value !== "").toBe(true);
}

describe("string-equality-local", () => {
  it("compares local string with literal using strict equality", () => {
    const marker = "import";
    verifyMarker(marker);
    console.log("STRING_EQUALITY_LOCAL_DONE");
  });
});
