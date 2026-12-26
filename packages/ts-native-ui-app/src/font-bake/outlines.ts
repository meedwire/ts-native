// The outlines of a face as text for the program: what `ts-native-ui-engine/box-tree/outlines.ts` reads. It is all numbers: for each letter
// how many contours, for each contour how many points, and for each point how far it is from the one before, in units of the face: x, that
// has below it whether the point is on the line, and y. The lowest bit of a distance is its sign.
import type { GlyphOutline } from "./ttf-reader";

type Point = { x: number; y: number; on: boolean };

// In a digit of base 45, one character: "#" is 0, and with 45 more there is another digit after it, 45 times as large.
const BASE = 45, ZERO = 35;
function digits(value: number): string {
  let out = "", rest = value;
  while (rest >= BASE) { out += String.fromCharCode(ZERO + BASE + rest % BASE); rest = Math.floor(rest / BASE); }
  return out + String.fromCharCode(ZERO + rest);
}
const signed = (value: number): number => value < 0 ? -value * 2 - 1 : value * 2;

/** `scale`: from the units of the font of the outline to those of the face. No outline: a letter with nothing to see. */
export function packOutline(outline: GlyphOutline | null, scale = 1): string {
  const contours = (outline?.contours ?? []).filter((contour) => contour.x.length > 1);
  let out = digits(contours.length), x = 0, y = 0;
  for (const contour of contours) {
    const points = startOnLine(contour.x.map((v, i) => ({ x: Math.round(v * scale), y: Math.round(contour.y[i]! * scale), on: contour.on[i]! })));
    out += digits(points.length);
    for (const point of points) {
      out += digits(signed(point.x - x) * 2 + (point.on ? 1 : 0)) + digits(signed(point.y - y));
      x = point.x;
      y = point.y;
    }
  }
  return out;
}
// TrueType may start a contour with a control point, or have nothing else in it: the line goes through the middle of two of them.
function startOnLine(points: Point[]): Point[] {
  const first = points.findIndex((point) => point.on);
  if (first >= 0) return [...points.slice(first), ...points.slice(0, first)];
  const a = points[points.length - 1]!, b = points[0]!;
  return [{ x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2), on: true }, ...points];
}
