import { console } from "native:console";
import { describe, it, expect } from "native:test";

type Obj = {
  x?: number;
  y: number;
};

describe("ts-native-strong-presence-flow", () => {
  it("set/read/delete/read keeps optional presence semantics", () => {
    const obj: Obj = { y: 10 };
    expect(obj.x).toBe(undefined);
    obj.x = 7;
    expect(obj.x).toBe(7);
    delete obj.x;
    expect(obj.x).toBe(undefined);
    obj.x = 11;
    expect(obj.x).toBe(11);
    expect(obj.y).toBe(10);
    console.log("TS_NATIVE_STRONG_PRESENCE_FLOW_DONE");
  });
});
