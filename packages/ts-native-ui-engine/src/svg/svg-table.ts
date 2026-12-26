// The outlines a drawing is made of, as rings of points in raw memory: nothing here makes an object, however many points a drawing has.
import { mem } from "native:mem";
import { reserveRegion } from "../box-tree/memory";

/** A part of a shape as lists of points, for a host that fills the shapes by itself. */
export interface NtuiSvgPoly {
  xs: number[];
  ys: number[];
  closed: boolean;
}

// POINT: x, y (f64). RING: its first point, how many there are, closed or not (i32).
export const SVG_POINT = 16, SVG_RING = 12;
const SVG_POINTS = 1 << 20, SVG_RINGS = 1 << 18;
export const svgPoints = reserveRegion(SVG_POINTS * SVG_POINT);
export const svgRings = reserveRegion(SVG_RINGS * SVG_RING);
export let svgPointCount = 0, svgRingCount = 0;

export function svgClear(): void { svgPointCount = 0; svgRingCount = 0; }
/** Starts a ring. The points that come after it are its own. */
export function svgRing(closed: number): void {
  if (svgRingCount === SVG_RINGS) return;
  const at = svgRings + svgRingCount * SVG_RING;
  svgRingCount += 1;
  mem.writeI32(at, 0, svgPointCount);
  mem.writeI32(at, 4, 0);
  mem.writeI32(at, 8, closed);
}
export function svgPoint(x: number, y: number): void {
  if (svgPointCount === SVG_POINTS) return;
  const at = svgPoints + svgPointCount * SVG_POINT, ring = svgRings + (svgRingCount - 1) * SVG_RING;
  svgPointCount += 1;
  mem.writeF64(at, 0, x);
  mem.writeF64(at, 8, y);
  mem.writeI32(ring, 4, mem.readI32(ring, 4) + 1);
}
export function svgCloseRing(): void { mem.writeI32(svgRings + (svgRingCount - 1) * SVG_RING, 8, 1); }
/** Takes the points of some rings through x' = a x + c y + e, y' = b x + d y + f. */
export function svgTransform(from: number, to: number, a: number, b: number, c: number, d: number, e: number, f: number): void {
  if (from >= to) return;
  const last = svgRings + (to - 1) * SVG_RING, end = mem.readI32(last, 0) + mem.readI32(last, 4);
  for (let i = mem.readI32(svgRings + from * SVG_RING, 0); i < end; i += 1) {
    const at = svgPoints + i * SVG_POINT, x = mem.readF64(at, 0), y = mem.readF64(at, 8);
    mem.writeF64(at, 0, a * x + c * y + e);
    mem.writeF64(at, 8, b * x + d * y + f);
  }
}

/** The length of a ring along its points, and back to the first one when it is closed. */
export function svgRingLength(r: number): number {
  const ring = svgRings + r * SVG_RING, first = mem.readI32(ring, 0), count = mem.readI32(ring, 4);
  let at = svgPoints + (mem.readI32(ring, 8) !== 0 ? first + count - 1 : first) * SVG_POINT, total = 0;
  for (let i = 0; i < count; i += 1) {
    const to = svgPoints + (first + i) * SVG_POINT, dx = mem.readF64(to, 0) - mem.readF64(at, 0), dy = mem.readF64(to, 8) - mem.readF64(at, 8);
    total += Math.sqrt(dx * dx + dy * dy);
    at = to;
  }
  return total;
}
const MOST_DASHES = 1 << 16;
/** The dashes of ring `r` as open rings after the others. `pattern`: on, off, on, off... in lengths; each ring starts `offset` into it. */
export function svgDash(r: number, pattern: readonly number[], offset: number): void {
  let period = 0;
  for (const part of pattern) period += part;
  const ring = svgRings + r * SVG_RING, first = mem.readI32(ring, 0), count = mem.readI32(ring, 4), closed = mem.readI32(ring, 8) !== 0, much = svgRingLength(r) / period * pattern.length > MOST_DASHES;
  if (count === 0) return;
  let part = 0, left = offset % period;
  if (left < 0) left += period;
  while (left >= (pattern[part] ?? 0)) { left -= pattern[part] ?? 0; part = (part + 1) % pattern.length; }
  left = (pattern[part] ?? 0) - left;
  let x = mem.readF64(svgPoints + first * SVG_POINT, 0), y = mem.readF64(svgPoints + first * SVG_POINT, 8);
  if (part % 2 === 0) { svgRing(0); svgPoint(x, y); }
  for (let i = 1; i < (closed ? count + 1 : count); i += 1) {
    const to = svgPoints + (first + (i === count ? 0 : i)) * SVG_POINT, ex = mem.readF64(to, 0), ey = mem.readF64(to, 8), length = Math.sqrt((ex - x) * (ex - x) + (ey - y) * (ey - y));
    let gone = 0;
    // Too many to be seen apart: one line.
    while (!much && length - gone > left) {
      gone += left;
      const at = gone / length, px = x + (ex - x) * at, py = y + (ey - y) * at;
      if (part % 2 !== 0) svgRing(0);
      svgPoint(px, py);
      part = (part + 1) % pattern.length;
      left = pattern[part] ?? 0;
    }
    left -= length - gone;
    if (part % 2 === 0) svgPoint(ex, ey);
    x = ex;
    y = ey;
  }
}

export function svgPolys(from: number, to: number): NtuiSvgPoly[] {
  const out: NtuiSvgPoly[] = [];
  for (let r = from; r < to; r += 1) {
    const ring = svgRings + r * SVG_RING, first = mem.readI32(ring, 0), xs: number[] = [], ys: number[] = [];
    for (let i = first; i < first + mem.readI32(ring, 4); i += 1) {
      xs.push(mem.readF64(svgPoints + i * SVG_POINT, 0));
      ys.push(mem.readF64(svgPoints + i * SVG_POINT, 8));
    }
    out.push({ xs, ys, closed: mem.readI32(ring, 8) !== 0 });
  }
  return out;
}
