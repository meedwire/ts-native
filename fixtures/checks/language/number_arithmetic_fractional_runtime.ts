import { console } from "native:console";
import { describe, it, expect } from "native:test";

interface NumberArrayBox {
  values: number[];
}

function flexLikeTarget(base: number, free: number, grow: number, total: number): number {
  return base + (free * grow) / total;
}

function clampRange(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function makeBox(): NumberArrayBox {
  const values: number[] = [];
  let cursor = 80;
  cursor += flexLikeTarget(60, 160, 2, 3);
  values.push(cursor);
  return { values };
}

describe("number-arithmetic-fractional-runtime", () => {
  it("preserves JS number arithmetic through division, comparison and compound assignment", () => {
    const growTwo = flexLikeTarget(60, 160, 2, 3);
    const growOne = flexLikeTarget(60, 160, 1, 3);
    expect(growTwo > 166.6).toBe(true);
    expect(growTwo < 166.7).toBe(true);
    expect(growOne > 113.3).toBe(true);
    expect(growOne < 113.4).toBe(true);
    expect(clampRange(growTwo, 0, 1000000) < 167).toBe(true);
    expect(clampRange(133.333333333333, 300, 1000000)).toBe(300);
    const positiveRemainder = 5.5 % 2;
    const negativeRemainder = -5.5 % 2;
    expect(positiveRemainder > 1.4).toBe(true);
    expect(positiveRemainder < 1.6).toBe(true);
    expect(negativeRemainder < -1.4).toBe(true);
    expect(negativeRemainder > -1.6).toBe(true);
    const overflowRemainder = ((__ntsc_force_overflow_marker(1) as number) % 97);
    expect(overflowRemainder !== overflowRemainder).toBe(true);

    let cursor = 80;
    cursor += growTwo;
    expect(cursor > 246.6).toBe(true);
    expect(cursor < 246.7).toBe(true);

    const values: number[] = [];
    values.push(cursor);
    expect((values[0] as number) > 246.6).toBe(true);
    expect((values[0] as number) < 246.7).toBe(true);

    const boxed = makeBox();
    expect((boxed.values[0] as number) > 246.6).toBe(true);
    expect((boxed.values[0] as number) < 246.7).toBe(true);
    console.log("NUMBER_ARITHMETIC_FRACTIONAL_DONE");
  });
});

function __ntsc_force_overflow_marker(value: number): number {
  let state = value;
  let i = 0;
  while (i < 1000) {
    state = state * 3 + 1;
    i += 1;
  }
  return state;
}
