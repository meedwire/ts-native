import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Map as M } from "native:map";

describe("native-map-alias", () => {
  it("supports import alias", () => {
    const m = new M<number, number>();
    m.set(9, 99);
    expect(m.get(9)).toBe(99);
    console.log("NATIVE_MAP_ALIAS_DONE");
  });
});

