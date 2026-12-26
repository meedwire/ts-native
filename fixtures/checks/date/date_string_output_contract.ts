import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Date } from "native:date";
import "native:string";

describe("date-string-output-contract", () => {
  it("keeps the millisecond field in toISOString", () => {
    expect(new Date(0).toISOString()).toBe("1970-01-01T00:00:00.000Z");
    expect(new Date(1710074096789).toISOString()).toBe("2024-03-10T12:34:56.789Z");
    expect(new Date(37230040).toISOString()).toBe("1970-01-01T10:20:30.040Z");
  });

  it("borrows from the second when the time value is negative", () => {
    expect(new Date(-1).toISOString()).toBe("1969-12-31T23:59:59.999Z");
    expect(new Date(-500).toISOString()).toBe("1969-12-31T23:59:59.500Z");
    expect(new Date(-1700000000123).toISOString()).toBe("1916-02-18T01:46:39.877Z");
  });

  it("pads a short year and signs an expanded one", () => {
    expect(new Date(Date.UTC(999, 0, 1)).toISOString()).toBe("0999-01-01T00:00:00.000Z");
    expect(new Date(Date.UTC(12345, 0, 1)).toISOString()).toBe("+012345-01-01T00:00:00.000Z");
    expect(new Date(8640000000000000).toISOString()).toBe("+275760-09-13T00:00:00.000Z");
    expect(new Date(-8640000000000000).toISOString()).toBe("-271821-04-20T00:00:00.000Z");
    expect(new Date(-62135596800000).toISOString()).toBe("0001-01-01T00:00:00.000Z");
  });

  it("spells toUTCString the way the specification does", () => {
    expect(new Date(0).toUTCString()).toBe("Thu, 01 Jan 1970 00:00:00 GMT");
    expect(new Date(1710074096789).toUTCString()).toBe("Sun, 10 Mar 2024 12:34:56 GMT");
    expect(new Date(Date.UTC(2024, 2, 3)).toUTCString()).toBe("Sun, 03 Mar 2024 00:00:00 GMT");
    expect(new Date(-1700000000123).toUTCString()).toBe("Fri, 18 Feb 1916 01:46:39 GMT");
  });

  it("shapes the locale strings the same way under any LANG", () => {
    const afternoon = new Date(2024, 5, 15, 9, 5, 3, 0);
    expect(afternoon.toLocaleDateString()).toBe("6/15/2024");
    expect(afternoon.toLocaleTimeString()).toBe("9:05:03 AM");
    expect(afternoon.toLocaleString()).toBe("6/15/2024, 9:05:03 AM");
    const midnight = new Date(2024, 5, 15, 0, 0, 0, 0);
    expect(midnight.toLocaleTimeString()).toBe("12:00:00 AM");
    const noon = new Date(2024, 5, 15, 12, 0, 0, 0);
    expect(noon.toLocaleTimeString()).toBe("12:00:00 PM");
    const evening = new Date(2024, 5, 15, 23, 59, 59, 0);
    expect(evening.toLocaleTimeString()).toBe("11:59:59 PM");
  });

  it("answers null from toJSON and Invalid Date from toString", () => {
    expect(new Date(0).toJSON()).toBe("1970-01-01T00:00:00.000Z");
    const invalid = new Date("nope");
    expect(invalid.toJSON()).toBe(null);
    expect(invalid.toString()).toBe("Invalid Date");
    expect(invalid.toDateString()).toBe("Invalid Date");
    expect(invalid.toTimeString()).toBe("Invalid Date");
    expect(invalid.toLocaleString()).toBe("Invalid Date");
    expect(invalid.toISOString()).toBe("Invalid Date");
    console.log("DATE_STRING_OUTPUT_CONTRACT_DONE");
  });
});
