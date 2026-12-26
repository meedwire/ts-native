import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { marker } from "./message";

function verifyMarker(value: string): void {
  expect(value === "import").toBe(true);
  expect(value !== "").toBe(true);
}

describe("string-equality-import", () => {
  it("compares imported string with literal using strict equality", () => {
    verifyMarker(marker);
    console.log("STRING_EQUALITY_IMPORT_DONE");
  });
});
