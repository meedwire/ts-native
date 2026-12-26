// `filter` and `backdrop-filter` as numbers. The functions that only change colors are matrices, and those that follow each other are one:
// the values of each are cut to what a color can be, so two become one only where the first has nothing to cut.
import "native:string";
import { Map } from "native:map";
import { mem } from "native:mem";
import {
  FILTER_BLUR, FILTER_BRIGHTNESS, FILTER_CONTRAST, FILTER_GRAYSCALE, FILTER_HUE, FILTER_INVERT, FILTER_OPACITY, FILTER_SATURATE, FILTER_SHADOW, ntuiWebFilterList, type FilterCall,
} from "../filter-spec";
import { colorIn, lookRecord } from "./looks";
import { reserveRegion } from "./memory";
import { L_BACKED, L_FILTERED, S_FILTER } from "./tables";

// STEP_BYTES (64 bytes): the kind, and then: MATRIX, 9 f32 by rows, 3 f32 that are added, how much of the alpha stays, and whether it cuts anything
// off; BLUR, the deviation; DROP, the shift, the deviation and the color. In px.
export const STEP_BYTES = 64;
export const P_KIND = 0, P_NUMBERS = 4, P_MORE = 40, P_ALPHA = 52, P_CUTS = 56, P_BLUR = 4, P_DX = 8, P_DY = 12, P_COLOR = 16;
export const STEP_MATRIX = 0, STEP_BLUR = 1, STEP_DROP = 2;
// FILTER: how many steps the filter has and how many the backdrop, how far the first one takes the ink in px, spare; then the steps of both.
const STEPS = 8, HEAD = 16;
export const FILTER = HEAD + STEP_BYTES * STEPS * 2;
export const FL_COUNT = 0, FL_BACK = 4, FL_REACH = 8, FL_STEPS = HEAD, FL_BACK_STEPS = HEAD + STEP_BYTES * STEPS;
// After the shared ones, one for each record of looks of its own.
const FILTERS = 1024;
export const filterTable = reserveRegion(FILTER * (FILTERS + 16384));
const filterKeys = new Map<string, number>();
let filterCount = 1;
// How far the filters of any style take ink from its box, in px.
export let filterReach = 0;
export function resetFilters(): void { filterKeys.clear(); filterCount = 1; }
export function filtersFull(): boolean { return filterCount > FILTERS - 128; }

// The record of a style, from the texts of `ntuiWebFilterText`.
export function addFilters(filter: string, backdrop: string): number {
  if (filter === "" && backdrop === "") return 0;
  const own = lookRecord(), key = own > 0 ? "" : filter + "|" + backdrop, known = own > 0 ? undefined : filterKeys.get(key);
  if (known !== undefined) return known;
  if (own === 0 && filterCount === FILTERS) return 0;
  const record = own > 0 ? FILTERS + own : filterCount, at = filterTable + record * FILTER;
  mem.fill(at, 0, FILTER);
  mem.writeI32(at, FL_COUNT, writeSteps(filter, at + FL_STEPS));
  mem.writeI32(at, FL_BACK, writeSteps(backdrop, at + FL_BACK_STEPS));
  const reach = reachOfSteps(at + FL_STEPS, mem.readI32(at, FL_COUNT));
  mem.writeF32(at, FL_REACH, reach);
  if (reach > filterReach) filterReach = reach;
  if (own === 0) { filterKeys.set(key, record); filterCount += 1; }
  return record;
}
// What a style with this record paints in another way.
export function filterBits(s: number): number {
  const at = filterTable + mem.readI32(s, S_FILTER) * FILTER;
  return (mem.readI32(at, FL_COUNT) > 0 ? L_FILTERED : 0) | (mem.readI32(at, FL_BACK) > 0 ? L_BACKED : 0);
}
function reachOfSteps(steps: number, count: number): number {
  let reach = 0;
  for (let i = 0; i < count; i++) {
    const at = steps + i * STEP_BYTES, kind = mem.readI32(at, P_KIND);
    if (kind === STEP_MATRIX) continue;
    reach += mem.readF32(at, P_BLUR) * 3 + (kind === STEP_DROP ? Math.max(Math.abs(mem.readF32(at, P_DX)), Math.abs(mem.readF32(at, P_DY))) : 0);
  }
  return Math.ceil(reach);
}

// Red, green and blue by rows, with what is added after the three, and the alpha.
const last: number[] = [], next: number[] = [];
function writeSteps(text: string, steps: number): number {
  const list = text === "" ? undefined : ntuiWebFilterList(text);
  if (list === undefined) return 0;
  let count = 0, open = false;
  for (const call of list) {
    const at = steps + count * STEP_BYTES;
    if (call.kind === FILTER_BLUR || call.kind === FILTER_SHADOW) {
      const drop = call.kind === FILTER_SHADOW, blur = pixelsIn(call.lengths[drop ? 2 : 0]);
      if (!drop && blur <= 0) continue;
      if (count === STEPS) return count;
      mem.writeI32(at, P_KIND, drop ? STEP_DROP : STEP_BLUR);
      mem.writeF32(at, P_BLUR, blur);
      if (drop) { mem.writeF32(at, P_DX, pixelsIn(call.lengths[0])); mem.writeF32(at, P_DY, pixelsIn(call.lengths[1])); mem.writeI32(at, P_COLOR, colorIn(call.color)); }
      open = false;
      count += 1;
      continue;
    }
    if (!matrixOf(call)) continue;
    // Goes into the matrix before it, unless that one cuts.
    if (open && !cutsOff(last)) { mixInto(last, next); writeMatrix(at - STEP_BYTES); continue; }
    if (count === STEPS) return count;
    last.length = 0;
    for (const n of next) last.push(n);
    writeMatrix(at);
    open = true;
    count += 1;
  }
  return count;
}
function pixelsIn(text: string | undefined): number { return text === undefined ? 0 : Number(text.slice(0, text.length - 2)); }
function writeMatrix(at: number): void {
  mem.writeI32(at, P_KIND, STEP_MATRIX);
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 3; i++) mem.writeF32(at, P_NUMBERS + (row * 3 + i) * 4, last[row * 4 + i]!);
    mem.writeF32(at, P_MORE + row * 4, last[row * 4 + 3]!);
  }
  mem.writeF32(at, P_ALPHA, last[12]!);
  mem.writeI32(at, P_CUTS, cutsOff(last) ? 1 : 0);
}
// Whether some color between black and white goes out of what a color can be.
function cutsOff(m: number[]): boolean {
  for (let row = 0; row < 12; row += 4) {
    let low = m[row + 3]!, high = low;
    for (let i = row; i < row + 3; i++) { if (m[i]! < 0) low += m[i]!; else high += m[i]!; }
    if (low < -0.0005 || high > 1.0005) return true;
  }
  return false;
}
// Both, one after the other, in the first.
function mixInto(first: number[], then: number[]): void {
  const was = first.slice();
  for (let row = 0; row < 12; row += 4) for (let i = 0; i < 4; i++) first[row + i] = then[row]! * was[i]! + then[row + 1]! * was[4 + i]! + then[row + 2]! * was[8 + i]! + (i === 3 ? then[row + 3]! : 0);
  first[12] = was[12]! * then[12]!;
}
function setNext(a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, more: number, alpha: number): void {
  next.length = 0;
  next.push(a, b, c, more, d, e, f, more, g, h, i, more, alpha);
}
// The matrices of Filter Effects 1 in `next`. False for a function that changes nothing.
function matrixOf(call: FilterCall): boolean {
  const kind = call.kind, n = call.amount;
  if (n === (kind === FILTER_BRIGHTNESS || kind === FILTER_CONTRAST || kind === FILTER_OPACITY || kind === FILTER_SATURATE ? 1 : 0)) return false;
  if (kind === FILTER_OPACITY) setNext(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, n);
  else if (kind === FILTER_BRIGHTNESS) setNext(n, 0, 0, 0, n, 0, 0, 0, n, 0, 1);
  else if (kind === FILTER_CONTRAST) setNext(n, 0, 0, 0, n, 0, 0, 0, n, 0.5 - n * 0.5, 1);
  else if (kind === FILTER_INVERT) setNext(1 - n * 2, 0, 0, 0, 1 - n * 2, 0, 0, 0, 1 - n * 2, n, 1);
  else if (kind === FILTER_SATURATE) setNext(0.213 + 0.787 * n, 0.715 - 0.715 * n, 0.072 - 0.072 * n, 0.213 - 0.213 * n, 0.715 + 0.285 * n, 0.072 - 0.072 * n, 0.213 - 0.213 * n, 0.715 - 0.715 * n, 0.072 + 0.928 * n, 0, 1);
  else if (kind === FILTER_HUE) {
    const turn = n * Math.PI / 180, c = Math.cos(turn), s = Math.sin(turn);
    setNext(0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
      0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0, 1);
  } else {
    const k = 1 - n;
    if (kind === FILTER_GRAYSCALE) setNext(0.2126 + 0.7874 * k, 0.7152 - 0.7152 * k, 0.0722 - 0.0722 * k, 0.2126 - 0.2126 * k, 0.7152 + 0.2848 * k, 0.0722 - 0.0722 * k, 0.2126 - 0.2126 * k, 0.7152 - 0.7152 * k, 0.0722 + 0.9278 * k, 0, 1);
    else setNext(0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k, 0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k, 0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k, 0, 1);
  }
  return true;
}

// A color through the matrices of a filter that has nothing else, and whether one of them cuts something off it.
const inPassing = reserveRegion(64);
export function cutsColor(steps: number, count: number, color: number): boolean { passThrough(steps, count, color); return mem.readI32(inPassing, 48) !== 0; }
export function passThrough(steps: number, count: number, color: number): number {
  for (let i = 0; i < 3; i++) mem.writeF64(inPassing, i * 8, ((color >>> (i * 8)) & 255) / 255);
  mem.writeI32(inPassing, 48, 0);
  for (let k = 0; k < count; k++) {
    const at = steps + k * STEP_BYTES;
    for (let row = 0; row < 3; row++) {
      const n = P_NUMBERS + row * 12;
      mem.writeF64(inPassing, 24 + row * 8, mem.readF32(at, n) * mem.readF64(inPassing, 0) + mem.readF32(at, n + 4) * mem.readF64(inPassing, 8) + mem.readF32(at, n + 8) * mem.readF64(inPassing, 16) + mem.readF32(at, P_MORE + row * 4));
    }
    for (let i = 0; i < 24; i += 8) {
      if (mem.readF64(inPassing, 24 + i) < -0.002 || mem.readF64(inPassing, 24 + i) > 1.002) mem.writeI32(inPassing, 48, 1);
      mem.writeF64(inPassing, i, Math.min(1, Math.max(0, mem.readF64(inPassing, 24 + i))));
    }
  }
  let out = color & -16777216;
  for (let i = 0; i < 3; i++) out |= Math.round(mem.readF64(inPassing, i * 8) * 255) << (i * 8);
  return out;
}
