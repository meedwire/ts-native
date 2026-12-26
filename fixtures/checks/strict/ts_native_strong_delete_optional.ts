import { console } from "native:console";
import { describe, it, expect } from "native:test";

type Obj = {
  x?: number;
  y: number;
};

describe("ts-native-strong-delete-optional", () => {
  it("clears optional field with delete without structural mutation", () => {
    const obj: Obj = { x: 1, y: 2 };
    expect(obj.x).toBe(1);
    delete obj.x;
    expect(obj.x).toBe(undefined);
    expect(obj.y).toBe(2);
    console.log("TS_NATIVE_STRONG_DELETE_OPTIONAL_DONE");
  });
});
