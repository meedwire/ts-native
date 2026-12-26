import { console } from "native:console";
import { describe, it, expect } from "native:test";

type Obj = {
  x: number;
  y: number;
};

type Key = "x" | "y";

function pickKey(flag: number): Key {
  if (flag > 0) return "x";
  return "y";
}

describe("ts-native-strong-union-key-dispatch", () => {
  it("reads and writes via closed literal union key without dynamic helper", () => {
    const obj: Obj = { x: 1, y: 2 };
    let key: Key = pickKey(1);
    expect(obj[key]).toBe(1);
    key = pickKey(0);
    expect(obj[key]).toBe(2);
    obj[key] = 10;
    expect(obj.y).toBe(10);
    key = pickKey(1);
    obj[key] = 3;
    expect(obj.x).toBe(3);
    console.log("TS_NATIVE_STRONG_UNION_KEY_DISPATCH_DONE");
  });
});
