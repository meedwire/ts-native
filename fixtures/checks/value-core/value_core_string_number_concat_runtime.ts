import { console } from "native:console";
import { describe, it, expect } from "native:test";

function concatPrefix(prefix: string | number, value: number): string {
  return (prefix as string) + value;
}

function concatSuffix(value: number, suffix: string | number): string {
  return value + (suffix as string);
}

function concatEither(left: string | number, right: string | number): string {
  return (left as string) + right;
}

describe("value-core-string-number-concat", () => {
  it("coerces number operands when either runtime operand is a string", () => {
    const directPrefix = "count=" + 7;
    const directSuffix = 7 + "ms";
    const genericPrefix = concatPrefix("score=", 42);
    const genericSuffix = concatSuffix(16, "px");
    const genericEitherLeft = concatEither("id-", 9);
    const genericEitherRight = concatEither(9, "-id");

    assertEqual("directPrefix", directPrefix, "count=7");
    assertEqual("directSuffix", directSuffix, "7ms");
    assertEqual("genericPrefix", genericPrefix, "score=42");
    assertEqual("genericSuffix", genericSuffix, "16px");
    assertEqual("genericEitherLeft", genericEitherLeft, "id-9");
    assertEqual("genericEitherRight", genericEitherRight, "9-id");
    expect(genericEitherRight === "9-id").toBe(true);
    console.log("VALUE_CORE_STRING_NUMBER_CONCAT_RUNTIME", genericEitherRight);
  });
});

function assertEqual(label: string, received: string, expected: string): void {
  if (received !== expected) {
    throw new Error(label + " expected " + expected + " received " + received);
  }
}
