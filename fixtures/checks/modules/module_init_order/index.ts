import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { b } from "./b";

describe("module-init-order", () => {
  it("keeps dependency init before consumer", () => {
    expect(b).toBe(2);
    console.log("MODULE_INIT_ORDER_DONE");
  });
});

