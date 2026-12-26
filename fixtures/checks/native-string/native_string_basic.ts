import { console } from "native:console";
import { describe, it, expect } from "native:test";
import "native:string";

describe("native-string-basic", () => {
  it("supports length/charCodeAt/charAt/slice/substring", () => {
    expect("abc".length).toBe(3);
    expect("abc".charCodeAt(1)).toBe(98);

    const missingCode = "abc".charCodeAt(9);
    expect(missingCode !== missingCode).toBe(true);

    const middle = "abcdef".slice(1, 4);
    expect(middle.length).toBe(3);
    expect(middle.charCodeAt(0)).toBe(98);
    expect(middle.charCodeAt(2)).toBe(100);

    const tail = "abcdef".slice(-3);
    expect(tail.length).toBe(3);
    expect(tail.charCodeAt(0)).toBe(100);
    expect(tail.charCodeAt(2)).toBe(102);

    const swapped = "abcdef".substring(4, 1);
    expect(swapped.length).toBe(3);
    expect(swapped.charCodeAt(0)).toBe(98);
    expect(swapped.charCodeAt(2)).toBe(100);

    const clamped = "abcdef".substring(-2, 2);
    expect(clamped.length).toBe(2);
    expect(clamped.charCodeAt(0)).toBe(97);
    expect(clamped.charCodeAt(1)).toBe(98);

    expect("abc".charAt(1).length).toBe(1);
    expect("abc".charAt(1).charCodeAt(0)).toBe(98);
    expect("abc".charAt(9).length).toBe(0);

    console.log("NATIVE_STRING_BASIC_DONE");
  });
});
