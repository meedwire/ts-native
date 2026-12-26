import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Date } from "native:date";
import "native:string";

describe("date-local-contract", () => {
  it("returns positive zero fields before the epoch", () => {
    const local = new Date(1969, 11, 31, 0, 0, 0, 0);
    expect(1 / local.getHours()).toBe(1 / 0);
    expect(1 / local.getMinutes()).toBe(1 / 0);
    expect(1 / local.getSeconds()).toBe(1 / 0);
    expect(1 / local.getMilliseconds()).toBe(1 / 0);
    const utc = new Date(-86400000);
    expect(1 / utc.getUTCHours()).toBe(1 / 0);
    expect(1 / utc.getUTCMinutes()).toBe(1 / 0);
    expect(1 / utc.getUTCSeconds()).toBe(1 / 0);
    expect(1 / utc.getUTCMilliseconds()).toBe(1 / 0);
  });

  it("reads back the wall clock it was built from", () => {
    const d = new Date(2024, 5, 15, 12, 30, 45, 250);
    expect(d.getFullYear()).toBe(2024);
    expect(d.getMonth()).toBe(5);
    expect(d.getDate()).toBe(15);
    expect(d.getHours()).toBe(12);
    expect(d.getMinutes()).toBe(30);
    expect(d.getSeconds()).toBe(45);
    expect(d.getMilliseconds()).toBe(250);
    expect(d.getDay()).toBe(6);
  });

  it("keeps the offset consistent with the UTC field it shifts", () => {
    const d = new Date(2024, 5, 15, 12, 30, 45, 250);
    const asUtc = Date.UTC(
      d.getFullYear(),
      d.getMonth(),
      d.getDate(),
      d.getHours(),
      d.getMinutes(),
      d.getSeconds(),
      d.getMilliseconds(),
    );
    expect((d.getTime() - asUtc) / 60000).toBe(d.getTimezoneOffset());
  });

  it("normalises an out of range local field", () => {
    const overflow = new Date(2024, 12, 1, 0, 0, 0, 0);
    expect(overflow.getFullYear()).toBe(2025);
    expect(overflow.getMonth()).toBe(0);
    const lastOfPreviousMonth = new Date(2024, 2, 0, 12, 0, 0, 0);
    expect(lastOfPreviousMonth.getMonth()).toBe(1);
    expect(lastOfPreviousMonth.getDate()).toBe(29);
    const rolled = new Date(2024, 5, 15, 12, 0, 0, 0);
    rolled.setMinutes(90);
    expect(rolled.getHours()).toBe(13);
    expect(rolled.getMinutes()).toBe(30);
  });

  it("revives an invalid date through setFullYear only", () => {
    const revived = new Date("nope");
    const result = revived.setUTCFullYear(2001);
    expect(result).toBe(978307200000);
    expect(revived.toISOString()).toBe("2001-01-01T00:00:00.000Z");

    const stillInvalid = new Date("nope");
    const refused = stillInvalid.setUTCMonth(5);
    expect(refused !== refused).toBe(true);
    expect(stillInvalid.toString()).toBe("Invalid Date");

    const retimed = new Date("nope");
    expect(retimed.setTime(1000)).toBe(1000);
    expect(retimed.toISOString()).toBe("1970-01-01T00:00:01.000Z");
  });

  it("answers a whole minute offset that survives the epoch", () => {
    const offsetNow = new Date(2024, 5, 15, 12, 0, 0, 0).getTimezoneOffset();
    const offsetEpoch = new Date(0).getTimezoneOffset();
    const offsetOld = new Date(Date.UTC(1900, 0, 1)).getTimezoneOffset();
    expect(offsetNow === offsetNow).toBe(true);
    expect(offsetEpoch === offsetEpoch).toBe(true);
    expect(offsetOld === offsetOld).toBe(true);
    expect(offsetNow > -900 && offsetNow < 900).toBe(true);
    expect(offsetOld > -900 && offsetOld < 900).toBe(true);
    console.log("DATE_LOCAL_CONTRACT_DONE");
  });
});
