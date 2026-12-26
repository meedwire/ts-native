// The reader of `filter` and what goes between two lists of it.
import { expect, test } from "bun:test";

Bun.plugin({
  name: "native-string-marker",
  setup(build) {
    build.module("native:string", () => ({ exports: {}, loader: "object" }));
  },
});

const { filterCallText, ntuiWebFilterList, ntuiWebFilterText } = await import("./filter-spec.ts");
const { ntuiWebMotionInterpolate } = await import("./motion-values.ts");

function read(raw: string): string | undefined { return ntuiWebFilterList(raw)?.map(filterCallText).join(" "); }

test("every function, in the order it was written", () => {
  const all = "blur(2px) brightness(0.5) contrast(2) drop-shadow(1px 2px 3px red) grayscale(0.4) hue-rotate(90deg) invert(1) opacity(0.5) saturate(3) sepia(0.2)";
  expect(read(all)).toBe(all);
  expect(read("none")).toBe("");
});
test("parts, angles, sums and what is left out", () => {
  expect(read("brightness(150%) invert() blur() hue-rotate()")).toBe("brightness(1.5) invert(1) blur(0px) hue-rotate(0deg)");
  expect(read("GrayScale(200%)opacity(3)")).toBe("grayscale(1) opacity(1)");
  expect(read("hue-rotate(0.25turn) hue-rotate(100grad) hue-rotate(0) hue-rotate(calc(45deg * 2))")).toBe("hue-rotate(90deg) hue-rotate(90deg) hue-rotate(0deg) hue-rotate(90deg)");
  expect(read("hue-rotate(-0.25turn) hue-rotate(-90deg)")).toBe("hue-rotate(-90deg) hue-rotate(-90deg)");
  expect(read("saturate(calc(100% + 0.5)) brightness(calc(1 - 3))")).toBe("saturate(1.5) brightness(0)");
  expect(read("drop-shadow(#f00 1px 2px) drop-shadow(1px 2px)")).toBe("drop-shadow(1px 2px 0px #f00) drop-shadow(1px 2px 0px)");
});
test("a list with something that is not understood says nothing", () => {
  for (const raw of ["gray", "gray(1)", "blur(-1px)", "blur(10%)", "blur(5)", "blur(1px 2px)", "brightness(-1)", "brightness(1px)", "hue-rotate(90)", "drop-shadow(1px)", "drop-shadow(1px red 2px)",
    "drop-shadow(1px 2px 3px 4px)", "drop-shadow(1px 2px -3px)", "drop-shadow(inset 1px 2px)", "url(#a)", "blur(2px) url(#a)", "blur(2px", "blur(2px), invert(1)", "none blur(2px)", ""]) expect([raw, read(raw)]).toEqual([raw, undefined]);
});
test("lengths in px and the color of the text", () => {
  const pixels = (v: { kind: string; value?: unknown; unit?: string }): number => (typeof v.value === "number" ? v.value * (v.unit === "em" ? 20 : 1) : 0);
  expect(ntuiWebFilterText("blur(0.5em) drop-shadow(1em 0 2px)", pixels, "#010203ff")).toBe("blur(10px) drop-shadow(20px 0px 2px #010203ff)");
  expect(ntuiWebFilterText("none", pixels, "red")).toBe("");
});

function between(from: string, to: string, p: number): string { return ntuiWebMotionInterpolate("filter", from, to, p, ""); }
test("from a list to another", () => {
  expect(between("blur(0px) brightness(1)", "blur(10px) brightness(2)", 0.5)).toBe("blur(5px) brightness(1.5)");
  expect(between("none", "blur(10px) grayscale(1)", 0.25)).toBe("blur(2.5px) grayscale(0.25)");
  expect(between("blur(4px) invert(1)", "blur(8px)", 0.5)).toBe("blur(6px) invert(0.5)");
  expect(between("hue-rotate(0deg)", "hue-rotate(360deg)", 0.25)).toBe("hue-rotate(90deg)");
  expect(between("none", "drop-shadow(0px 10px 4px rgba(0, 0, 0, 1))", 0.5)).toBe("drop-shadow(0px 5px 2px rgba(0, 0, 0, 0.5))");
  // Another unit is met in a sum, and a curve that goes past the end stays in what the function takes.
  expect(between("blur(1em)", "blur(10px)", 0.5)).toBe("blur(calc(1em * 0.5 + 10px * 0.5))");
  expect(between("blur(2px) opacity(0.5)", "blur(0px) opacity(1)", 1.2)).toBe("blur(0px) opacity(1)");
});
test("lists that do not go together change halfway", () => {
  expect(between("blur(2px) invert(1)", "invert(1) blur(2px)", 0.4)).toBe("blur(2px) invert(1)");
  expect(between("blur(2px) invert(1)", "invert(1) blur(2px)", 0.6)).toBe("invert(1) blur(2px)");
});
