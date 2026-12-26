// What some outlines cover of each pixel, 0..1, for the tests.
import { mem } from "native:mem";
import { clearMarks, endShape, layMarks, startShape } from "./svg-marks.ts";
import { svgFill } from "./svg-raster.ts";
import { type NtuiSvgPoly, svgClear, svgPoint, svgRing } from "./svg-table.ts";

export function coverage(polys: NtuiSvgPoly[], evenOdd: boolean, width: number, height: number): number[] {
  svgClear();
  for (const poly of polys) {
    svgRing(1);
    for (let i = 0; i < poly.xs.length; i += 1) svgPoint(poly.xs[i]!, poly.ys[i]!);
  }
  clearMarks();
  startShape(width, 0, 0, 0, 1, false, false);
  svgFill(0, polys.length, evenOdd ? 1 : 0, width, height, false);
  endShape();
  const out: number[] = [], layer = layMarks(width, height, 0);
  for (let i = 0; i < width * height; i += 1) out.push(mem.readU8(layer, i * 4 + 3) / 255);
  return out;
}
