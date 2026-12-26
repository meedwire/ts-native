import { console } from "native:console";
import { describe, it, expect } from "native:test";

function denseFrameMath(seed: number): number {
  const a0 = seed + 0;
  const a1 = seed + 1;
  const a2 = seed + 2;
  const a3 = seed + 3;
  const a4 = seed + 4;
  const a5 = seed + 5;
  const a6 = seed + 6;
  const a7 = seed + 7;
  const a8 = seed + 8;
  const a9 = seed + 9;
  const a10 = seed + 10;
  const a11 = seed + 11;
  const a12 = seed + 12;
  const a13 = seed + 13;
  const a14 = seed + 14;
  const a15 = seed + 15;
  const a16 = seed + 16;
  const a17 = seed + 17;
  const a18 = seed + 18;
  const a19 = seed + 19;
  const a20 = seed + 20;

  const sum =
    a0 +
    a1 +
    a2 +
    a3 +
    a4 +
    a5 +
    a6 +
    a7 +
    a8 +
    a9 +
    a10 +
    a11 +
    a12 +
    a13 +
    a14 +
    a15 +
    a16 +
    a17 +
    a18 +
    a19 +
    a20;
  const band = 5 & 3;
  const bor = 5 | 3;
  const bxor = 5 ^ 3;
  return sum + band + bor + bxor;
}

describe("function-frame-stability", () => {
  it("keeps deterministic values under dense local frame usage", () => {
    const got = denseFrameMath(1);
    expect(got).toBe(245);
    console.log("FUNCTION_FRAME_STABILITY_DONE");
  });
});
