import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Date } from "native:date";
import "native:string";

describe("date-time-value-contract", () => {
  it("truncates a fractional time value toward zero", () => {
    expect(new Date(1.7).getTime()).toBe(1);
    expect(new Date(-1.7).getTime()).toBe(-1);
    expect(new Date(1500.5).getTime()).toBe(1500);
    const clock = new Date(0);
    expect(clock.setTime(1.9)).toBe(1);
    expect(clock.getTime()).toBe(1);
  });

  it("clips the time value to the representable range", () => {
    expect(new Date(8640000000000000).getTime()).toBe(8640000000000000);
    expect(new Date(-8640000000000000).getTime()).toBe(-8640000000000000);
    const over = new Date(8640000000000001).getTime();
    const under = new Date(-8640000000000001).getTime();
    const infinite = new Date(1 / 0).getTime();
    const negInfinite = new Date(-1 / 0).getTime();
    const notANumber = new Date(0 / 0).getTime();
    expect(over !== over).toBe(true);
    expect(under !== under).toBe(true);
    expect(infinite !== infinite).toBe(true);
    expect(negInfinite !== negInfinite).toBe(true);
    expect(notANumber !== notANumber).toBe(true);
  });

  it("invalidates a date whose setter overflows the range", () => {
    const far = new Date(0);
    const result = far.setUTCFullYear(300000);
    expect(result !== result).toBe(true);
    expect(far.toString()).toBe("Invalid Date");
    const clipped = new Date(0);
    const clippedResult = clipped.setTime(8640000000000001);
    expect(clippedResult !== clippedResult).toBe(true);
    expect(clipped.toString()).toBe("Invalid Date");
  });

  it("maps a two digit year onto 1900 in the constructor and in UTC only", () => {
    expect(Date.UTC(99, 0, 1)).toBe(915148800000);
    expect(Date.UTC(0, 0, 1)).toBe(-2208988800000);
    expect(Date.UTC(100, 0, 1)).toBe(-59011459200000);
    const kept = new Date(0);
    kept.setUTCFullYear(99);
    expect(kept.getUTCFullYear()).toBe(99);
  });

  it("reaches years before 1900 and before year one", () => {
    expect(Date.UTC(1800, 5, 15)).toBe(-5350406400000);
    expect(Date.UTC(-1, 0, 1)).toBe(-62198755200000);
    expect(Date.UTC(1, 0, 1)).toBe(-2177452800000);
    expect(Date.parse("0001-01-01T00:00:00.000Z")).toBe(-62135596800000);
    const ancient = new Date(Date.UTC(1800, 5, 15));
    expect(ancient.getUTCFullYear()).toBe(1800);
    expect(ancient.getUTCMonth()).toBe(5);
    expect(ancient.getUTCDate()).toBe(15);
    console.log("DATE_TIME_VALUE_CONTRACT_DONE");
  });
});
