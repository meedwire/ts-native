import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Map } from "native:map";

describe("native-map-basic", () => {
  it("supports set/get/has/delete/clear/size", () => {
    const m = new Map<number, number>();
    expect(m.size).toBe(0);
    m.set(1, 11);
    m.set(2, 22);
    expect(m.get(1)).toBe(11);
    expect(m.has(2)).toBe(true);
    expect(m.size).toBe(2);
    expect(m.delete(1)).toBe(true);
    expect(m.get(1)).toBe(undefined);
    expect(m.size).toBe(1);
    m.clear();
    expect(m.size).toBe(0);
    console.log("NATIVE_MAP_BASIC_DONE");
  });
});

