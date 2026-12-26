// The text specs the web layer hands the renderer for gradients and shadows (decoration-spec.ts), checked
// against the renderer's own parser so the two ends of the transport cannot drift apart.
import { expect, test } from "bun:test";

// The CSS package pulls the `native:string` intrinsic module in; under Bun it is only a marker.
Bun.plugin({
  name: "native-string-marker",
  setup(build) {
    build.module("native:string", () => ({ exports: {}, loader: "object" }));
  },
});

const { ntuiWebBackgroundImageSpec, ntuiWebBoxShadowSpecs } = await import("./decoration-spec.ts");

const NO_RADII = [0, 0, 0, 0];

function gradient(raw: string, width: number = 100, height: number = 50, radii: number[] = NO_RADII): string {
  return ntuiWebBackgroundImageSpec(raw, width, height, radii, "#ffffffff", 16);
}

test("linear gradient: to right, two stops", () => {
  expect(gradient("linear-gradient(to right, red, blue)")).toBe("lg 90 0 0 0 0 2 0 #ff0000ff 1 #0000ffff");
});

test("linear gradient: default direction is to bottom", () => {
  expect(gradient("linear-gradient(#000, #fff)")).toBe("lg 180 0 0 0 0 2 0 #000000ff 1 #ffffffff");
});

test("angles in deg, turn, grad, rad", () => {
  expect(gradient("linear-gradient(45deg, red, blue)").startsWith("lg 45 ")).toBe(true);
  expect(gradient("linear-gradient(0.25turn, red, blue)").startsWith("lg 90 ")).toBe(true);
  expect(gradient("linear-gradient(100grad, red, blue)").startsWith("lg 90 ")).toBe(true);
  expect(gradient("linear-gradient(0, red, blue)").startsWith("lg 0 ")).toBe(true);
});

test("to <corner> follows the box shape", () => {
  // a square: to top right is 45deg
  expect(gradient("linear-gradient(to top right, red, blue)", 50, 50).startsWith("lg 45 ")).toBe(true);
  expect(gradient("linear-gradient(to bottom left, red, blue)", 50, 50).startsWith("lg 225 ")).toBe(true);
});

test("stops: percentages, px against the gradient line, auto distribution", () => {
  expect(gradient("linear-gradient(to right, red 10%, lime 50%, blue 90%)")).toBe(
    "lg 90 0 0 0 0 3 0.1 #ff0000ff 0.5 #00ff00ff 0.9 #0000ffff",
  );
  // 100px wide, to right: 25px is 0.25
  expect(gradient("linear-gradient(to right, red 25px, blue)")).toBe("lg 90 0 0 0 0 2 0.25 #ff0000ff 1 #0000ffff");
  // missing middle positions are spread evenly
  expect(gradient("linear-gradient(to right, red, lime, yellow, blue)")).toBe(
    "lg 90 0 0 0 0 4 0 #ff0000ff 0.3333 #00ff00ff 0.6667 #ffff00ff 1 #0000ffff",
  );
  // two positions on one color make two stops
  expect(gradient("linear-gradient(to right, red 0 50%, blue 50% 100%)")).toBe(
    "lg 90 0 0 0 0 4 0 #ff0000ff 0.5 #ff0000ff 0.5 #0000ffff 1 #0000ffff",
  );
  // a stop never goes backwards
  expect(gradient("linear-gradient(to right, red 60%, blue 20%)")).toBe("lg 90 0 0 0 0 2 0.6 #ff0000ff 0.6 #0000ffff");
});

test("colors: rgba, hex alpha, transparent, currentcolor", () => {
  expect(gradient("linear-gradient(to right, rgba(255, 0, 0, 0.5), transparent)")).toBe("lg 90 0 0 0 0 2 0 #ff000080 1 #00000000");
  expect(gradient("linear-gradient(to right, currentcolor, #00ff0080)")).toBe("lg 90 0 0 0 0 2 0 #ffffffff 1 #00ff0080");
});

test("radii go into the spec", () => {
  expect(gradient("linear-gradient(red, blue)", 100, 50, [10, 20, 30, 40])).toBe("lg 180 10 20 30 40 2 0 #ff0000ff 1 #0000ffff");
});

test("radial: default is farthest-corner ellipse at the center", () => {
  const spec = gradient("radial-gradient(red, blue)", 100, 50);
  // farthest-side 50 x 25, times sqrt(2)
  expect(spec).toBe("rg 50 25 70.7107 35.3553 0 0 0 0 2 0 #ff0000ff 1 #0000ffff");
});

test("radial: circle, sizes and positions", () => {
  expect(gradient("radial-gradient(circle closest-side, red, blue)", 100, 50)).toBe("rg 50 25 25 25 0 0 0 0 2 0 #ff0000ff 1 #0000ffff");
  expect(gradient("radial-gradient(circle 10px at 20px 30%, red, blue)", 100, 50)).toBe("rg 20 15 10 10 0 0 0 0 2 0 #ff0000ff 1 #0000ffff");
  expect(gradient("radial-gradient(ellipse 30px 20px at left top, red, blue)", 100, 50)).toBe("rg 0 0 30 20 0 0 0 0 2 0 #ff0000ff 1 #0000ffff");
  expect(gradient("radial-gradient(circle at top, red, blue)", 100, 50).startsWith("rg 50 0 ")).toBe(true);
});

test("a first color may have two positions", () => {
  expect(gradient("linear-gradient(red 0 50%, blue 0)")).toBe("lg 180 0 0 0 0 3 0 #ff0000ff 0.5 #ff0000ff 0.5 #0000ffff");
  expect(gradient("radial-gradient(red 0 50%, blue)").startsWith("rg 50 25 70.7107 35.3553 0 0 0 0 3 ")).toBe(true);
});

test("around a center, by angles; a repeating one says the same", () => {
  expect(gradient("conic-gradient(red, blue)")).toBe("cg 50 25 0 0 0 0 0 0 2 0 #ff0000ff 1 #0000ffff");
  expect(gradient("conic-gradient(from 90deg at 10px top, red 0.25turn, blue 180deg 75%)")).toBe("cg 10 0 0.25 0 0 0 0 0 3 0.25 #ff0000ff 0.5 #0000ffff 0.75 #0000ffff");
  expect(gradient("conic-gradient(from 10px, red, blue)")).toBe("");
  expect(gradient("conic-gradient(red 10px, blue)")).toBe("");
  expect(gradient("repeating-linear-gradient(red, blue 10px)")).toBe("lg 180 0 0 0 0 2 0 #ff0000ff 0.2 #0000ffff");
});

test("what is not supported is dropped", () => {
  expect(gradient("")).toBe("");
  expect(gradient("none")).toBe("");
  expect(gradient("url(a.png)")).toBe("");
  expect(gradient("linear-gradient(red)")).toBe("");
  expect(gradient("linear-gradient(red, 30%, blue)")).toBe("");
  expect(gradient("linear-gradient(to nowhere, red, blue)")).toBe("");
  expect(gradient("linear-gradient(red, nocolor)")).toBe("");
  expect(gradient("linear-gradient(to right, red, blue)", 0, 50)).toBe("");
});

test("the first supported layer is painted", () => {
  expect(gradient("url(a.png), linear-gradient(to right, red, blue)")).toBe("lg 90 0 0 0 0 2 0 #ff0000ff 1 #0000ffff");
});

function shadows(raw: string): string[] {
  return ntuiWebBoxShadowSpecs(raw, "#112233ff", 16, [4, 4, 4, 4], [2, 2, 2, 2]);
}

test("box-shadow: offsets, blur, spread, color", () => {
  expect(shadows("2px 3px 4px 5px rgba(0, 0, 0, 0.5)")).toEqual(["bs 0 2 3 4 5 #00000080 4 4 4 4"]);
  expect(shadows("0 2px red")).toEqual(["bs 0 0 2 0 0 #ff0000ff 4 4 4 4"]);
  expect(shadows("red 1px 1px")).toEqual(["bs 0 1 1 0 0 #ff0000ff 4 4 4 4"]);
});

test("box-shadow: no color is currentcolor, em lengths use the font size", () => {
  expect(shadows("1px 1px")).toEqual(["bs 0 1 1 0 0 #112233ff 4 4 4 4"]);
  expect(shadows("0.5em 0 0 red")).toEqual(["bs 0 8 0 0 0 #ff0000ff 4 4 4 4"]);
});

test("box-shadow: inset uses the padding-box radii; several shadows keep CSS order", () => {
  expect(shadows("inset 0 0 6px black, 0 4px 8px rgba(0,0,0,.3)")).toEqual([
    "bs 1 0 0 6 0 #000000ff 2 2 2 2",
    "bs 0 0 4 8 0 #0000004d 4 4 4 4",
  ]);
});

test("box-shadow: none and invalid values", () => {
  expect(shadows("none")).toEqual([]);
  expect(shadows("")).toEqual([]);
  expect(shadows("1px")).toEqual([]);
  expect(shadows("1px 2px 3px 4px 5px red")).toEqual([]);
  expect(shadows("1px 2px -3px red")).toEqual([]);
  expect(shadows("1px 2px red blue")).toEqual([]);
  // one bad shadow drops the whole declaration
  expect(shadows("1px 1px red, garbage")).toEqual([]);
});

test("to <corner> on a box that is not square matches atan2 of the host", () => {
  const base = (Math.atan(50 / 100) * 180) / Math.PI;
  const angleOf = (spec: string): number => Number(spec.split(" ")[1]);
  expect(angleOf(gradient("linear-gradient(to top right, red, blue)", 100, 50))).toBeCloseTo(base, 3);
  expect(angleOf(gradient("linear-gradient(to bottom right, red, blue)", 100, 50))).toBeCloseTo(180 - base, 3);
  expect(angleOf(gradient("linear-gradient(to bottom left, red, blue)", 100, 50))).toBeCloseTo(180 + base, 3);
  expect(angleOf(gradient("linear-gradient(to top left, red, blue)", 100, 50))).toBeCloseTo(360 - base, 3);
  // very thin and very tall boxes (atan argument far from 1)
  expect(angleOf(gradient("linear-gradient(to top right, red, blue)", 1000, 1))).toBeCloseTo((Math.atan(1 / 1000) * 180) / Math.PI, 3);
  expect(angleOf(gradient("linear-gradient(to top right, red, blue)", 1, 1000))).toBeCloseTo((Math.atan(1000) * 180) / Math.PI, 3);
});
