import { console } from "native:console";
import { describe, it, expect } from "native:test";

function dynamic(value: unknown): unknown { return value; }

describe("truthiness-string-number", () => {
  it("applies JS-like truthiness for strings and numbers in control flow", () => {
    let score = 0;

    if (dynamic("")) {
      score = score + 100;
    } else {
      score = score + 1;
    }

    if (dynamic("a")) {
      score = score + 2;
    } else {
      score = score + 200;
    }

    if (dynamic(0)) {
      score = score + 300;
    } else {
      score = score + 4;
    }

    if (dynamic(-1)) {
      score = score + 8;
    } else {
      score = score + 400;
    }

    expect(score).toBe(15);
    console.log("TRUTHINESS_STRING_NUMBER_DONE");
  });
});
