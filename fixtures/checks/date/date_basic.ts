import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Date } from "native:date";

describe("date-basic", () => {
  it("supports now/getTime/valueOf in native:date", () => {
    const now = Date.now();
    const d = new Date(now);
    expect(now > 0).toBe(true);
    expect(d.getTime()).toBe(now);
    expect(d.valueOf()).toBe(now);
    console.log("DATE_DONE");
  });
});
