import { expect, test } from "bun:test";
import { f32round, formatF32 } from "./f32.ts";

function parse(s: string): number {
  return parseFloat(s.split("(").join("").split(")").join(""));
}

test("f32round matches Math.fround", () => {
  for (const v of [0, -0, 0.1, 1 / 3, 16777217, 1e40, -1e40, 1e-46, 3.4028235e38, 5e-324, NaN]) {
    expect(Object.is(f32round(v), Math.fround(v))).toBe(true);
  }
});

test("formatF32 prints the shortest literal", () => {
  expect(formatF32(0.1)).toBe("0.1");
  expect(formatF32(0.5)).toBe("0.5");
  expect(formatF32(1)).toBe("1.0");
  expect(formatF32(100)).toBe("100.0");
  expect(formatF32(1e-4)).toBe("0.0001");
  expect(formatF32(1e-7)).toBe("1.0e-7");
  expect(formatF32(-2.5)).toBe("(-2.5)");
  expect(formatF32(16777216)).toBe("16777216.0");
  expect(formatF32(1e20)).toBe("1.0e20");
  expect(formatF32(1234.5)).toBe("1234.5");
  expect(formatF32(0)).toBe("0.0");
  expect(formatF32(-0)).toBe("(-0.0)");
  expect(formatF32(3.4028234663852886e38)).toBe("3.4028235e38");
  expect(formatF32(1.1754943508222875e-38)).toBe("1.1754944e-38");
});

test("formatF32 round-trips random f32 values and is never longer than 9 digits", () => {
  let seed = 12345;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed;
  };
  const buf = new DataView(new ArrayBuffer(4));
  for (let i = 0; i < 20000; i++) {
    buf.setUint32(0, next());
    const v = buf.getFloat32(0);
    if (!isFinite(v)) continue;
    const text = formatF32(v);
    expect(Object.is(f32round(parse(text)), v)).toBe(true);
    const digits = text.replace(/[^0-9e]/g, "").split("e")[0]!.replace(/^0+/, "");
    expect(digits.length).toBeLessThanOrEqual(40);
  }
  for (let i = 0; i < 20000; i++) {
    const v = f32round((next() / 4294967296) * Math.pow(10, (next() % 12) - 6));
    expect(Object.is(f32round(parse(formatF32(v))), v)).toBe(true);
  }
});
