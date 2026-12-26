import { console } from "native:console";
import { describe, it, expect } from "native:test";

class A {
  value = 1;

  score(): number {
    return this.value;
  }
}

class B extends A {
  value = 2;

  score(): number {
    return super.score() + 1;
  }
}

class C extends B {
  value = 3;

  score(): number {
    return super.score() + 1;
  }

  read(): number {
    return this.value;
  }
}

describe("class-extends-chain-unbound", () => {
  it("executes", () => {
    const c = new C();
    expect(c.score()).toBe(5);

    const f = c.read;
    const rebound = { value: 10, read: f };
    expect(rebound.read()).toBe(10);
    expect(c.read()).toBe(3);

    console.log("CLASS_EXTENDS_CHAIN_UNBOUND_OK");
  });
});
