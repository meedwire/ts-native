// `transform` / `transform-origin` -> "tf a b c d e f" (transform-spec.ts), checked against the matrices the
// host's Math produces and against the renderer's own reader, so the two ends of the transport cannot drift.
import { expect, test } from "bun:test";

const { ntuiWebTransformSpec } = await import("./transform-spec.ts");

function numbers(spec: string): number[] {
  expect(spec.startsWith("tf ")).toBe(true);
  return spec.slice(3).split(" ").map((token) => Number(token));
}

function spec(transform: string, origin: string = "", width: number = 100, height: number = 40, fontSize: number = 16): string {
  return ntuiWebTransformSpec(transform, origin, width, height, fontSize);
}

function close(actual: number[], expected: number[]): void {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) expect(Math.abs(actual[i]! - expected[i]!)).toBeLessThan(1e-3);
}

test("none, empty and invalid values are not transforms", () => {
  expect(spec("none")).toBe("");
  expect(spec("")).toBe("");
  expect(spec("wobble(3)")).toBe("");
  expect(spec("translate(3)")).toBe("");
  expect(spec("rotate(10)")).toBe("");
  expect(spec("scale(1px)")).toBe("");
  expect(spec("translate(10px, 5px, 3px)")).toBe("");
  expect(spec("matrix(1, 2, 3)")).toBe("");
  expect(spec("translate(10px) garbage")).toBe("");
});

test("translate in px, em, rem and % of the border box", () => {
  expect(spec("translate(20px, 10px)")).toBe("tf 1 0 0 1 20 10");
  expect(spec("translate(20px)")).toBe("tf 1 0 0 1 20 0");
  expect(spec("translateX(5px)")).toBe("tf 1 0 0 1 5 0");
  expect(spec("translateY(-5px)")).toBe("tf 1 0 0 1 0 -5");
  expect(spec("translate(50%, 100%)")).toBe("tf 1 0 0 1 50 40");
  expect(spec("translateY(50%)")).toBe("tf 1 0 0 1 0 20");
  expect(spec("translate(1em, 2rem)", "", 100, 40, 10)).toBe("tf 1 0 0 1 10 32");
  expect(spec("translate(0, 0)")).toBe("tf 1 0 0 1 0 0");
});

test("scale folds the origin (default center)", () => {
  // x' = 2 (x - 50) + 50 = 2x - 50; y' = 2 (y - 20) + 20 = 2y - 20
  expect(spec("scale(2)")).toBe("tf 2 0 0 2 -50 -20");
  expect(spec("scale(2)", "top left")).toBe("tf 2 0 0 2 0 0");
  expect(spec("scale(2, 1)", "0 0")).toBe("tf 2 0 0 1 0 0");
  expect(spec("scaleX(0.5)", "left")).toBe("tf 0.5 0 0 1 0 0");
  expect(spec("scaleY(3)", "bottom")).toBe("tf 1 0 0 3 0 -80");
});

test("rotate matches the host's Math for every angle unit", () => {
  for (const degrees of [0, 15, 30, 45, 90, 180, 270, -45, 360, 725]) {
    const r = (degrees * Math.PI) / 180;
    const c = Math.cos(r);
    const s = Math.sin(r);
    // about the center (50, 20)
    const expected = [c, s, -s, c, 50 - (c * 50 - s * 20), 20 - (s * 50 + c * 20)];
    close(numbers(spec(`rotate(${degrees}deg)`)), expected);
    close(numbers(spec(`rotate(${r}rad)`)), expected);
    close(numbers(spec(`rotate(${degrees / 360}turn)`)), expected);
    close(numbers(spec(`rotate(${(degrees * 400) / 360}grad)`)), expected);
  }
});

test("rotate(90deg) about the center is exact enough to read", () => {
  expect(spec("rotate(90deg)")).toBe("tf 0 1 -1 0 70 -30");
});

test("skew, skewX and skewY", () => {
  expect(spec("skewX(45deg)", "0 0")).toBe("tf 1 0 1 1 0 0");
  expect(spec("skewY(45deg)", "0 0")).toBe("tf 1 1 0 1 0 0");
  close(numbers(spec("skew(10deg, 5deg)", "0 0")), [1, Math.tan((5 * Math.PI) / 180), Math.tan((10 * Math.PI) / 180), 1, 0, 0]);
  close(numbers(spec("skew(10deg)", "0 0")), [1, 0, Math.tan((10 * Math.PI) / 180), 1, 0, 0]);
  // skewX about the center: x' = x + tan * (y - 20) -> e = -tan * 20
  close(numbers(spec("skewX(45deg)")), [1, 0, 1, 1, -20, 0]);
});

test("matrix() is taken as written, then folded with the origin", () => {
  expect(spec("matrix(1, 0, 0, 1, 7, 9)")).toBe("tf 1 0 0 1 7 9");
  expect(spec("matrix(2, 0, 0, 2, 0, 0)", "0 0")).toBe("tf 2 0 0 2 0 0");
});

test("a function list composes left to right (the last one is applied first)", () => {
  // translate(10px, 0) scale(2, 1): x' = 2x + 10
  expect(spec("translate(10px, 0) scale(2, 1)", "0 0")).toBe("tf 2 0 0 1 10 0");
  // scale(2, 1) translate(10px, 0): x' = 2 (x + 10) = 2x + 20
  expect(spec("scale(2, 1) translate(10px, 0)", "0 0")).toBe("tf 2 0 0 1 20 0");
  // rotate(90deg) translate(10px, 0) about the origin: the translation is rotated too
  expect(spec("rotate(90deg) translate(10px, 0)", "0 0")).toBe("tf 0 1 -1 0 0 10");
});

test("transform-origin: keywords, lengths, percentages, order and invalid values", () => {
  expect(spec("scale(2)", "left top")).toBe("tf 2 0 0 2 0 0");
  expect(spec("scale(2)", "top left")).toBe("tf 2 0 0 2 0 0");
  expect(spec("scale(2)", "right bottom")).toBe("tf 2 0 0 2 -100 -40");
  expect(spec("scale(2)", "bottom right")).toBe("tf 2 0 0 2 -100 -40");
  expect(spec("scale(2)", "center")).toBe("tf 2 0 0 2 -50 -20");
  expect(spec("scale(2)", "top")).toBe("tf 2 0 0 2 -50 0");
  expect(spec("scale(2)", "right")).toBe("tf 2 0 0 2 -100 -20");
  expect(spec("scale(2)", "10px 5px")).toBe("tf 2 0 0 2 -10 -5");
  expect(spec("scale(2)", "25% 50%")).toBe("tf 2 0 0 2 -25 -20");
  expect(spec("scale(2)", "10px")).toBe("tf 2 0 0 2 -10 -20");
  expect(spec("scale(2)", "left 10px")).toBe("tf 2 0 0 2 0 -10");
  expect(spec("scale(2)", "10px 5px 3px")).toBe("tf 2 0 0 2 -10 -5");
  // invalid: the initial 50% 50% stays
  expect(spec("scale(2)", "banana")).toBe("tf 2 0 0 2 -50 -20");
  expect(spec("scale(2)", "left right")).toBe("tf 2 0 0 2 -50 -20");
  expect(spec("scale(2)", "top bottom")).toBe("tf 2 0 0 2 -50 -20");
});
