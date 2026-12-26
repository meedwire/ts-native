import { console } from "native:console";
import { describe, it, expect } from "native:test";

type Obj = {
  x?: number;
  y: number;
};

describe("ts-native-strong-optional-chain-typed", () => {
  it("reads optional field with typed optional chain path", () => {
    const a: Obj = { y: 1 };
    const b: Obj = { x: 9, y: 2 };
    expect(a?.x).toBe(undefined);
    expect(b?.x).toBe(9);
    console.log("TS_NATIVE_STRONG_OPTIONAL_CHAIN_TYPED_DONE");
  });
});
