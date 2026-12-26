import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Date } from "native:date";
import "native:string";

describe("date-supported-contract", () => {
  it("supports constructor/statics/getters/setters/string APIs with deterministic output", () => {
    const d = new Date(0);
    expect(d.getTime()).toBe(0);
    expect(d.valueOf()).toBe(0);
    const iso = d.toISOString();
    const utc = d.toUTCString();
    const json = d.toJSON();
    expect(iso.length > 0).toBe(true);
    expect(utc.length > 0).toBe(true);
    expect(json !== null).toBe(true);
    expect(d.getUTCFullYear()).toBe(1970);
    expect(d.getUTCMonth()).toBe(0);
    expect(d.getUTCDate()).toBe(1);
    expect(d.getUTCHours()).toBe(0);
    expect(d.getUTCMinutes()).toBe(0);
    expect(d.getUTCSeconds()).toBe(0);
    expect(d.getUTCMilliseconds()).toBe(0);
    const localYear = d.getFullYear();
    const localMonth = d.getMonth();
    const localDay = d.getDate();
    const localHours = d.getHours();
    const localMinutes = d.getMinutes();
    const localSeconds = d.getSeconds();
    const localMilliseconds = d.getMilliseconds();
    const localWeekDay = d.getDay();
    expect(localYear === localYear).toBe(true);
    expect(localMonth === localMonth).toBe(true);
    expect(localDay === localDay).toBe(true);
    expect(localHours === localHours).toBe(true);
    expect(localMinutes === localMinutes).toBe(true);
    expect(localSeconds === localSeconds).toBe(true);
    expect(localMilliseconds === localMilliseconds).toBe(true);
    expect(localWeekDay === localWeekDay).toBe(true);

    const copy = new Date(d);
    expect(copy.getTime()).toBe(0);

    const parsed = Date.parse("1970-01-01T00:00:00.000Z");
    expect(parsed).toBe(0);
    const parsedInvalid = Date.parse("invalid-date");
    expect(parsedInvalid !== parsedInvalid).toBe(true);
    expect(Date.UTC(1970, 0, 1, 0, 0, 0, 0)).toBe(0);

    const s1 = new Date(0);
    expect(s1.setUTCFullYear(2001)).toBe(978307200000);
    expect(s1.toISOString().length > 0).toBe(true);

    const invalid = new Date("invalid-date");
    expect(invalid.toString()).toBe("Invalid Date");
    expect(invalid.toJSON()).toBe(null);
    const invalidTime = invalid.getTime();
    expect(invalidTime !== invalidTime).toBe(true);

    console.log("DATE_SUPPORTED_DONE");
  });
});
