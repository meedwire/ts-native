import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Set } from "native:set";

describe("native-set-basic", () => {
  it("supports add/has/delete/clear/size", () => {
    const s = new Set<number>();
    expect(s.size).toBe(0);
    s.add(1);
    s.add(2);
    s.add(2);
    expect(s.has(1)).toBe(true);
    expect(s.has(3)).toBe(false);
    expect(s.size).toBe(2);
    expect(s.delete(1)).toBe(true);
    expect(s.has(1)).toBe(false);
    expect(s.size).toBe(1);
    s.clear();
    expect(s.size).toBe(0);
    console.log("NATIVE_SET_BASIC_DONE");
  });
});
