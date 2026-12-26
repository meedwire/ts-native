import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Date as D } from "native:date";

describe("date-alias", () => {
  it("supports alias import", () => {
    const now = D.now();
    const d = new D(now);
    expect(d.getTime()).toBe(now);
    console.log("DATE_ALIAS_DONE");
  });
});
