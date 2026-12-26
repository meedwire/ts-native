import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Set as S } from "native:set";

describe("native-set-alias", () => {
  it("supports import alias", () => {
    const s = new S<number>();
    s.add(9);
    expect(s.has(9)).toBe(true);
    console.log("NATIVE_SET_ALIAS_DONE");
  });
});
