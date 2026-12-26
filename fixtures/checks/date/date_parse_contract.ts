import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Date } from "native:date";
import "native:string";

describe("date-parse-contract", () => {
  it("reads the Date Time String Format down to the millisecond", () => {
    expect(Date.parse("2024-03-10T12:34:56.789Z")).toBe(1710074096789);
    expect(Date.parse("2024-03-10T12:34:56Z")).toBe(1710074096000);
    expect(Date.parse("2024-03-10T12:34Z")).toBe(1710074040000);
    expect(Date.parse("2024-03-10")).toBe(1710028800000);
    expect(Date.parse("2024-03")).toBe(1709251200000);
    expect(Date.parse("2024")).toBe(1704067200000);
    expect(Date.parse("2024-03-10t12:00:00z")).toBe(1710072000000);
  });

  it("honours the fraction width and the zone offset", () => {
    expect(Date.parse("2024-03-10T00:00:00.5Z")).toBe(1710028800500);
    expect(Date.parse("2024-03-10T00:00:00.123456Z")).toBe(1710028800123);
    expect(Date.parse("2024-03-10T12:00:00+02:00")).toBe(1710064800000);
    expect(Date.parse("2024-03-10T12:00:00-03:00")).toBe(1710082800000);
    expect(Date.parse("2024-03-10T12:00:00+0200")).toBe(1710064800000);
    expect(Date.parse("1970-01-01T00:00:00.000+00:00")).toBe(0);
  });

  it("reaches before the epoch and outside the four digit years", () => {
    expect(Date.parse("1969-07-20T20:17:40.123Z")).toBe(-14182939877);
    expect(Date.parse("+010000-01-01T00:00:00.000Z")).toBe(253402300800000);
    expect(Date.parse("-000001-01-01T00:00:00.000Z")).toBe(-62198755200000);
    expect(Date.parse("+275760-09-13T00:00:00.000Z")).toBe(8640000000000000);
  });

  it("rolls a day past the end of its month and rejects the rest", () => {
    expect(Date.parse("2024-02-30T00:00:00Z")).toBe(1709251200000);
    expect(Date.parse("2024-03-10T24:00:00Z")).toBe(1710115200000);
    const badMonth = Date.parse("2024-13-01T00:00:00Z");
    const badDay = Date.parse("2024-01-32T00:00:00Z");
    const zeroDay = Date.parse("2024-01-00T00:00:00Z");
    const badHour = Date.parse("2024-03-10T25:00:00Z");
    const badMinute = Date.parse("2024-03-10T12:60:00Z");
    const leapSecond = Date.parse("2016-12-31T23:59:60Z");
    const padded = Date.parse("  2024-03-10T00:00:00Z  ");
    const garbage = Date.parse("not-a-date");
    const empty = Date.parse("");
    expect(badMonth !== badMonth).toBe(true);
    expect(badDay !== badDay).toBe(true);
    expect(zeroDay !== zeroDay).toBe(true);
    expect(badHour !== badHour).toBe(true);
    expect(badMinute !== badMinute).toBe(true);
    expect(leapSecond !== leapSecond).toBe(true);
    expect(padded !== padded).toBe(true);
    expect(garbage !== garbage).toBe(true);
    expect(empty !== empty).toBe(true);
  });

  it("still reads the legacy shapes engines accept", () => {
    expect(Date.parse("Sun, 10 Mar 2024 00:00:00 GMT")).toBe(1710028800000);
    expect(Date.parse("Sun, 10 Mar 2024 00:00:00 +0300")).toBe(1710018000000);
    expect(Date.parse("Thu, 01 Jan 1970 00:00:00 GMT")).toBe(0);
    expect(Date.parse("Thu Jan 01 1970 00:00:00 GMT+0000")).toBe(0);
    console.log("DATE_PARSE_CONTRACT_DONE");
  });
});
