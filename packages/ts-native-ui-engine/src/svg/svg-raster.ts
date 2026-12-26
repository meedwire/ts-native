// Fills and strokes the outlines of `svg-table.ts` as marks (`svg-marks.ts`). Each row of pixels is cut by 16 lines. What a line covers is
// exact along x, and a line knows what is inside by the rule of the shape, so outlines on top of each other never count twice.
import { mem } from "native:mem";
import { reserveRegion } from "../box-tree/memory";
import { CELL, MOST_WIDE, markRow, markRows, stepTable, touchedTable } from "./svg-marks.ts";
import { SVG_POINT, SVG_RING, svgPoint, svgPoints, svgRing, svgRingCount, svgRings } from "./svg-table.ts";

const LINES = 16, WEIGHT = 1 / LINES, MOST_LINES = 1 << 17;
// EDGE: x where the first line cuts it, how much x grows per line (f64), its last line, 1 down or -1 up, the next one that starts at the
// same line (i32). The ones the current line cuts are in CUTS, from left to right: x, growth (f64), last line, direction (i32).
const EDGE = 32, EDGES = 1 << 19, CUT = 24, CUTS = 1 << 16;
const edgeTable = reserveRegion(EDGE * EDGES), startTable = reserveRegion(MOST_LINES * 4), cutTable = reserveRegion(CUT * CUTS);
export const SVG_MOST_SIDE = Math.min(MOST_LINES / LINES, MOST_WIDE);
let edgeCount = 0, cutCount = 0, topLine = 0, endLine = 0, rowLeft = 0, rowRight = 0, slanted = 0;

function addEdge(x0: number, y0: number, x1: number, y1: number, down: number, lines: number): void {
  let first = Math.ceil(y0 * LINES - 0.5), last = Math.ceil(y1 * LINES - 0.5) - 1;
  if (first < 0) first = 0;
  if (last > lines - 1) last = lines - 1;
  if (first > last || edgeCount + 1 >= EDGES) return;
  const slope = (x1 - x0) / (y1 - y0), start = startTable + first * 4;
  edgeCount += 1;
  const at = edgeTable + edgeCount * EDGE;
  mem.writeF64(at, 0, x0 + ((first + 0.5) / LINES - y0) * slope);
  mem.writeF64(at, 8, slope / LINES);
  mem.writeI32(at, 16, last);
  mem.writeI32(at, 20, down);
  mem.writeI32(at, 24, mem.readI32(start, 0));
  mem.writeI32(start, 0, edgeCount);
  if (first < topLine) topLine = first;
  if (last >= endLine) endLine = last + 1;
}
function addEdges(from: number, to: number, height: number): void {
  const lines = height * LINES;
  edgeCount = 0;
  cutCount = 0;
  slanted = 0;
  topLine = lines;
  endLine = 0;
  for (let r = from; r < to; r += 1) {
    const ring = svgRings + r * SVG_RING, count = mem.readI32(ring, 4), first = svgPoints + mem.readI32(ring, 0) * SVG_POINT, end = first + count * SVG_POINT;
    if (count < 2) continue;
    let x0 = mem.readF64(end - SVG_POINT, 0), y0 = mem.readF64(end - SVG_POINT, 8);
    for (let at = first; at < end; at += SVG_POINT) {
      const x1 = mem.readF64(at, 0), y1 = mem.readF64(at, 8);
      if (y0 < y1) addEdge(x0, y0, x1, y1, 1, lines);
      else if (y0 > y1) addEdge(x1, y1, x0, y0, -1, lines);
      x0 = x1;
      y0 = y1;
    }
  }
}
// Puts a cut where it belongs. They come almost in order from the line before.
function placeCut(count: number, x: number, grows: number, last: number, down: number): void {
  let at = cutTable + count * CUT;
  while (at > cutTable && mem.readF64(at - CUT, 0) > x) {
    mem.writeF64(at, 0, mem.readF64(at - CUT, 0));
    mem.writeF64(at, 8, mem.readF64(at - CUT, 8));
    mem.writeI32(at, 16, mem.readI32(at - CUT, 16));
    mem.writeI32(at, 20, mem.readI32(at - CUT, 20));
    at -= CUT;
  }
  mem.writeF64(at, 0, x);
  mem.writeF64(at, 8, grows);
  mem.writeI32(at, 16, last);
  mem.writeI32(at, 20, down);
}
function stepEdges(line: number): void {
  let count = 0;
  slanted = 0;
  for (let i = 0; i < cutCount; i += 1) {
    const at = cutTable + i * CUT, last = mem.readI32(at, 16), grows = mem.readF64(at, 8);
    if (last < line) continue;
    if (grows !== 0) slanted = 1;
    placeCut(count, mem.readF64(at, 0) + grows, grows, last, mem.readI32(at, 20));
    count += 1;
  }
  const start = startTable + line * 4;
  for (let e = mem.readI32(start, 0); e > 0 && count < CUTS; ) {
    const at = edgeTable + e * EDGE, grows = mem.readF64(at, 8);
    if (grows !== 0) slanted = 1;
    placeCut(count, mem.readF64(at, 0), grows, mem.readI32(at, 16), mem.readI32(at, 20));
    count += 1;
    e = mem.readI32(at, 24);
  }
  mem.writeI32(start, 0, 0);
  cutCount = count;
}
// From here to the right the line is inside (or no longer), for `weight` of the lines of its row.
function coverFrom(x: number, weight: number, width: number): void {
  const inside = x < 0 ? 0 : x > width ? width : x, pixel = Math.floor(inside), rest = (inside - pixel) * weight, at = stepTable + pixel * 8;
  mem.writeF64(at, 0, mem.readF64(at, 0) + weight - rest);
  mem.writeF64(at, 8, mem.readF64(at, 8) + rest);
  mem.writeU8(touchedTable, pixel >> 3, 1);
  mem.writeU8(touchedTable, (pixel + 1) >> 3, 1);
  if (pixel < rowLeft) rowLeft = pixel;
  if (pixel + 1 > rowRight) rowRight = pixel + 1;
}
function coverLine(evenOdd: number, weight: number, width: number): void {
  let winding = 0;
  for (let i = 0; i < cutCount; i += 1) {
    const at = cutTable + i * CUT, was = evenOdd === 1 ? winding & 1 : winding === 0 ? 0 : 1;
    winding += mem.readI32(at, 20);
    const is = evenOdd === 1 ? winding & 1 : winding === 0 ? 0 : 1;
    if (was !== is) coverFrom(mem.readF64(at, 0), is === 1 ? weight : -weight, width);
  }
}
// How many rows, from this line on, are cut in the same places all the way.
function sameRows(line: number): number {
  if (slanted === 1) return 0;
  let end = endLine;
  for (let i = 0; i < cutCount; i += 1) end = Math.min(end, mem.readI32(cutTable, i * CUT + 16) + 1);
  let next = line + 1;
  while (next < end && mem.readI32(startTable, next * 4) === 0) next += 1;
  return (next - line) >> 4;
}
/** Leaves the marks of the rings `from`..`to` in a drawing of `width` x `height`. `small`: as one mask. */
export function svgFill(from: number, to: number, evenOdd: number, width: number, height: number, small: boolean): void {
  addEdges(from, to, height);
  const end = Math.ceil(endLine / LINES);
  for (let y = Math.floor(topLine / LINES); y < end;) {
    const line = y * LINES;
    rowLeft = width;
    rowRight = 0;
    stepEdges(line);
    const rows = small ? 0 : sameRows(line);
    if (rows > 0) {
      coverLine(evenOdd, 1, width);
      markRows(y, rows, rowLeft, rowRight);
      // Nothing starts or ends in the lines that are left out.
      y += rows;
      continue;
    }
    let slants = slanted;
    coverLine(evenOdd, WEIGHT, width);
    for (let l = line + 1; l < line + LINES; l += 1) {
      stepEdges(l);
      slants |= slanted;
      coverLine(evenOdd, WEIGHT, width);
    }
    if (slants === 0 && !small) markRows(y, 1, rowLeft, rowRight);
    else markRow(y, rowLeft, rowRight);
    y += 1;
  }
}

// ---- strokes -----------------------------------------------------------------------------------------------------------

export const NTUI_SVG_CAP_BUTT = 0;
export const NTUI_SVG_CAP_ROUND = 1;
export const NTUI_SVG_CAP_SQUARE = 2;
export const NTUI_SVG_JOIN_MITER = 0;
export const NTUI_SVG_JOIN_ROUND = 1;
export const NTUI_SVG_JOIN_BEVEL = 2;

// A stroke is what its line sweeps to one side and, walked back, to the other. Both turn the same way everywhere, so the nonzero rule makes
// one shape of them however they cross. The side of a direction (dx, dy) is at (dy, -dx).
// The points of an arc about (x, y), from the one at (nx, ny) from it, through `angle`, without either end: those are known exactly.
function arc(x: number, y: number, nx: number, ny: number, angle: number, radius: number, tolerance: number): void {
  const flat = tolerance < radius ? 2 * Math.sqrt((2 * tolerance) / radius) : 2, steps = Math.min(64, Math.max(1, Math.ceil(angle / flat)));
  const cos = Math.cos(angle / steps), sin = Math.sin(angle / steps);
  let dx = nx, dy = ny;
  for (let i = 1; i < steps; i += 1) {
    const turned = dx * cos - dy * sin;
    dy = dx * sin + dy * cos;
    dx = turned;
    svgPoint(x + dx, y + dy);
  }
}
// The side at a corner between two directions of length 1. `room`: how much of the lines around it an inner corner can take.
function corner(x: number, y: number, ax: number, ay: number, bx: number, by: number, half: number, room: number, join: number, miterLimit: number, tolerance: number): void {
  const cross = ax * by - ay * bx, dot = ax * bx + ay * by, px = ay * half, py = -ax * half, qx = by * half, qy = -bx * half;
  if (Math.abs(cross) < 1e-9 && dot > 0) { svgPoint(x + qx, y + qy); return; }
  const middle = Math.sqrt(Math.max(0, (1 + dot) / 2)), mx = px + qx, my = py + qy, length = Math.sqrt(mx * mx + my * my);
  if (cross < 0) {
    // Where the two sides meet, unless the lines are too short for that.
    if (middle > 1e-9 && half * Math.sqrt(1 - middle * middle) <= room * middle) { svgPoint(x + (mx / length) * (half / middle), y + (my / length) * (half / middle)); return; }
    svgPoint(x + px, y + py);
    svgPoint(x, y);
    svgPoint(x + qx, y + qy);
    return;
  }
  if (join === NTUI_SVG_JOIN_MITER && dot > -1 + 1e-9 && middle > 1e-9 && length > 1e-12 && 1 / middle <= miterLimit) {
    svgPoint(x + (mx / length) * (half / middle), y + (my / length) * (half / middle));
    return;
  }
  svgPoint(x + px, y + py);
  if (join === NTUI_SVG_JOIN_ROUND && half * (1 - middle) > tolerance) arc(x, y, px, py, Math.atan2(Math.abs(cross), dot), half, tolerance);
  svgPoint(x + qx, y + qy);
}
// Points in the same place have no direction: only the first one stays. Returns how many are left.
function distinct(ring: number): number {
  const first = svgPoints + mem.readI32(ring, 0) * SVG_POINT, count = mem.readI32(ring, 4);
  let kept = 0;
  for (let i = 0; i < count; i += 1) {
    const x = mem.readF64(first, i * SVG_POINT), y = mem.readF64(first, i * SVG_POINT + 8), last = first + (kept - 1) * SVG_POINT;
    if (kept > 0 && Math.abs(mem.readF64(last, 0) - x) < 1e-9 && Math.abs(mem.readF64(last, 8) - y) < 1e-9) continue;
    mem.writeF64(first, kept * SVG_POINT, x);
    mem.writeF64(first, kept * SVG_POINT + 8, y);
    kept += 1;
  }
  const end = first + (kept - 1) * SVG_POINT;
  if (mem.readI32(ring, 8) !== 0 && kept > 1 && Math.abs(mem.readF64(first, 0) - mem.readF64(end, 0)) < 1e-9 && Math.abs(mem.readF64(first, 8) - mem.readF64(end, 8)) < 1e-9) kept -= 1;
  return kept;
}
// The side of a line of `count` points, `step` bytes apart. An open one goes on with its end, as far as the first point of the way back.
function strokeSide(first: number, step: number, count: number, closed: boolean, half: number, cap: number, join: number, miterLimit: number, tolerance: number): void {
  const last = first + (count - 1) * step, parts = closed ? count + 1 : count - 1;
  let from = closed ? last : first, x = mem.readF64(from, 0), y = mem.readF64(from, 8), ax = 0, ay = 0, before = 0;
  for (let i = 0; i < parts; i += 1) {
    const to = from === last ? first : from + step, ex = mem.readF64(to, 0), ey = mem.readF64(to, 8), length = Math.sqrt((ex - x) * (ex - x) + (ey - y) * (ey - y)), bx = (ex - x) / length, by = (ey - y) / length;
    if (i > 0) corner(x, y, ax, ay, bx, by, half, Math.min(before, length) / 2, join, miterLimit, tolerance);
    else if (!closed) {
      const beyond = cap === NTUI_SVG_CAP_SQUARE ? half : 0;
      svgPoint(x + by * half - bx * beyond, y - bx * half - by * beyond);
    }
    from = to;
    x = ex;
    y = ey;
    ax = bx;
    ay = by;
    before = length;
  }
  if (closed) return;
  const beyond = cap === NTUI_SVG_CAP_SQUARE ? half : 0;
  svgPoint(x + ay * half + ax * beyond, y - ax * half + ay * beyond);
  if (cap === NTUI_SVG_CAP_ROUND) arc(x, y, ay * half, -ax * half, Math.PI, half, tolerance);
}
function strokeRing(ring: number, width: number, cap: number, join: number, miterLimit: number, tolerance: number): void {
  const half = width / 2, count = distinct(ring), first = svgPoints + mem.readI32(ring, 0) * SVG_POINT, closed = mem.readI32(ring, 8) !== 0 && count > 2;
  if (count === 0) return;
  if (count === 1) {
    // A dot shows only with ends that go beyond it.
    const x = mem.readF64(first, 0), y = mem.readF64(first, 8);
    if (cap === NTUI_SVG_CAP_BUTT) return;
    svgRing(1);
    svgPoint(x + half, cap === NTUI_SVG_CAP_ROUND ? y : y - half);
    if (cap === NTUI_SVG_CAP_ROUND) { arc(x, y, half, 0, 2 * Math.PI, half, tolerance); return; }
    svgPoint(x + half, y + half);
    svgPoint(x - half, y + half);
    svgPoint(x - half, y - half);
    return;
  }
  svgRing(1);
  strokeSide(first, SVG_POINT, count, closed, half, cap, join, miterLimit, tolerance);
  if (closed) svgRing(1);
  strokeSide(first + (count - 1) * SVG_POINT, -SVG_POINT, count, closed, half, cap, join, miterLimit, tolerance);
}
/** Adds the outlines of the strokes along the rings `from`..`to`. `tolerance`: how far a round part may be from a true one. */
export function svgStroke(from: number, to: number, width: number, cap: number, join: number, miterLimit: number, tolerance: number): void {
  if (width <= 0) return;
  for (let r = from; r < to; r += 1) strokeRing(svgRings + r * SVG_RING, width, cap, join, miterLimit, tolerance);
}
/** Where the rings that come next start. */
export function svgRingsSoFar(): number { return svgRingCount; }
