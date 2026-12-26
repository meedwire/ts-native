import { console } from "native:console";
import { describe, it, expect } from "native:test";

function clearNumbers(values: number[]): void {
  values.length = 0;
}

function clearStrings(values: string[]): void {
  values.length = 0;
}

describe("native-array-length-reset", () => {
  it("resets typed number array size inside helper", () => {
    const values: number[] = [];
    values.push(10);
    values.push(20);
    values.push(30);

    clearNumbers(values);
    values.push(40);

    expect(values.length).toBe(1);
    expect(values[0]).toBe(40);
  });

  it("resets typed string array size inside helper", () => {
    const values: string[] = [];
    values.push("first");
    values.push("second");

    clearStrings(values);
    values.push("third");

    expect(values.length).toBe(1);
    expect(values[0]).toBe("third");
  });

  console.log("NATIVE_ARRAY_LENGTH_RESET_DONE");
});
