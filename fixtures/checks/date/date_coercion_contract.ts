import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Date } from "native:date";
import "native:string";

// Date is not number: explicitly request its numeric primitive before arithmetic.
function elapsed(from: Date, to: Date): number {
  return +to - +from;
}

function verifyNumericCoercion(start: Date, end: Date): void {
  expect(+end - +start).toBe(4000);
  expect(+end).toBe(5000);
  expect(-end).toBe(-5000);
  expect(+end / 2).toBe(2500);
  expect(+end * 2).toBe(10000);
  expect(+end % 3000).toBe(2000);
}

describe("date-coercion-contract", () => {
  it("takes the numeric primitive under arithmetic", () => {
    const start = new Date(1000);
    const end = new Date(5000);
    verifyNumericCoercion(start, end);
    expect(elapsed(new Date(1500), new Date(5000))).toBe(3500);
  });

  it("carries the coercion through parameters and parentheses", () => {
    const from = new Date("2024-03-10T00:00:00Z");
    const to = new Date("2024-03-11T06:30:00Z");
    expect(elapsed(from, to) / 3600000).toBe(30.5);
    expect(elapsed(from, to)).toBe(109800000);
  });

  it("orders two dates by their time value", () => {
    const earlier = new Date(1000);
    const later = new Date(5000);
    const twin = new Date(1000);
    expect(earlier < later).toBe(true);
    expect(later > earlier).toBe(true);
    expect(earlier <= twin).toBe(true);
    expect(earlier >= twin).toBe(true);
    expect(later <= earlier).toBe(false);
  });

  it("takes the string primitive under concatenation", () => {
    const epoch = new Date(0);
    const rendered = epoch.toString();
    const asText = "" + epoch;
    const interpolated = `${epoch}`;
    const prefixed = "at " + epoch;
    const expected = "at " + rendered;
    expect(asText).toBe(rendered);
    expect(interpolated).toBe(rendered);
    expect(prefixed).toBe(expected);
    const invalid = new Date("nope");
    const invalidText = "v=" + invalid;
    expect(invalidText).toBe("v=Invalid Date");
  });

  it("leaves the result of a method alone", () => {
    const d = new Date(1710074096789);
    expect(d.getTime() + 1).toBe(1710074096790);
    expect(d.getUTCFullYear() - 1).toBe(2023);
    expect(d.toISOString().length > 0).toBe(true);
    expect(d.toUTCString().length).toBe(29);
    console.log("DATE_COERCION_CONTRACT_DONE");
  });
});
