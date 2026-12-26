// What a style paints: colors, shadows and gradients as records. Colors are r | g << 8 | b << 16 | a << 24, not premultiplied.
import "native:string";
import { mem } from "native:mem";
import { Map } from "native:map";
import type { ParsedValue } from "@meedwire/ts-native-ui-css";
import { parseValue } from "@meedwire/ts-native-ui-css";
import { ntuiWebBackgroundImageSpec, ntuiWebBoxShadowSpecs, ntuiWebGradientRepeats } from "../decoration-spec";
import { ntuiWebMotionTfPair, type NtuiWebMotionTfFunction } from "../motion-values";
import { ntuiWebTransformLength, ntuiWebTransformOrigin, ntuiWebTransformSpec, ntuiWebTransformValues } from "../transform-spec";
import { reserveRegion } from "./memory";
import { PX } from "./tables";

export function rgba(r: number, g: number, b: number, a: number): number {
  return Math.round(r) | (Math.round(g) << 8) | (Math.round(b) << 16) | (Math.round(a * 255) << 24);
}
export const BLACK = -16777216;
function linear(level: number): number { const x = level / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }
// A color with its strongest channel a third of the way up or down.
function toned(color: number, by: number): number {
  let top = 0, out = color & BLACK;
  for (let i = 0; i < 24; i += 8) top = Math.max(top, (color >>> i) & 255);
  if (top === 0) return by > 0 ? out | 0x545454 : color;
  const k = Math.max(0, Math.min(1, top / 255 + by)) / (top / 255) * 256 / 255;
  for (let i = 0; i < 24; i += 8) out |= Math.min(255, Math.floor(((color >>> i) & 255) * k)) << i;
  return out;
}
// The dark or the light side of a border in relief, as Chrome paints it (measured over 3000 colors): one with nothing darker below it
// gets lighter on both sides, and one that is almost white stays.
export function reliefOf(color: number, dark: boolean): number {
  const light = 0.2126 * linear(color & 255) + 0.7152 * linear((color >>> 8) & 255) + 0.0722 * linear((color >>> 16) & 255);
  if (light >= 0.01445) return dark ? toned(color, -0.33) : light > 0.835 ? color : toned(color, 0.33);
  const up = toned(color, 0.33);
  return dark ? up : toned(up, 0.33);
}
export function colorOf(v: ParsedValue | undefined, ink: number, fallback: number): number {
  if (v === undefined) return fallback;
  if (v.kind === "keyword" || v.kind === "string") return v.value.toLowerCase() === "currentcolor" ? ink : fallback;
  if (v.kind !== "color") return fallback;
  return v.text === "currentcolor" ? ink : rgba(v.r, v.g, v.b, v.a);
}
const hexDigits = "0123456789abcdef";
export function hexOf(color: number): string {
  let out = "#";
  for (let i = 0; i < 4; i++) { const part = (color >>> (i * 8)) & 255; out += hexDigits.charAt(part >> 4) + hexDigits.charAt(part & 15); }
  return out;
}
export function colorIn(text: string): number {
  const parsed = parseValue("color", text);
  return colorOf(parsed, 0, 0);
}

// SHADOW: offset, blur, spread, color, inset. The shadows of a style are together, in CSS order.
export const SHADOW = 32;
export const H_DX = 0, H_DY = 4, H_BLUR = 8, H_SPREAD = 12, H_COLOR = 16, H_INSET = 20;
// After the shared ones, four for each transform.
const SHADOWS = 32768, OWN_SHADOWS = 4;
export const shadowTable = reserveRegion(1 << 22);
let shadowCount = 1;
// Whether any style has a negative z-index.
export let anyBehind = 0;
export function noteBehind(): void { anyBehind = 1; }
// How far the shadows of any style go beyond their box, in units.
export let shadowReach = 0;
export function noteReach(units: number): void { if (units > shadowReach) shadowReach = units; }
const shadowKeys = new Map<string, number>(), gradientKeys = new Map<string, number>();
// Returns first | count << 24.
export function addShadows(raw: string, ink: number, fontSize: number): number { return shadowsOf(raw, ink, fontSize, ownLooks > 0); }
// Those of a text, that have no spread and are never inside. The tail of a soft one goes further than its blur.
export function addGlows(raw: string, ink: number, fontSize: number): number {
  const list = shadowsOf(raw, ink, fontSize, false), first = list & 0xffffff;
  for (let i = first; i < first + (list >>> 24); i++) {
    const at = shadowTable + i * SHADOW, dx = Math.abs(mem.readI32(at, H_DX)), dy = Math.abs(mem.readI32(at, H_DY));
    if (mem.readI32(at, H_INSET) !== 0 || mem.readI32(at, H_SPREAD) !== 0) return 0;
    noteReach((dx > dy ? dx : dy) + mem.readI32(at, H_BLUR) * 2);
  }
  return list;
}
function shadowsOf(raw: string, ink: number, fontSize: number, own: boolean): number {
  if (raw === "" || raw === "none") return 0;
  const key = own ? "" : raw + "|" + ink + "|" + fontSize, known = own ? undefined : shadowKeys.get(key);
  if (known !== undefined) return known;
  const none = [0, 0, 0, 0], all = ntuiWebBoxShadowSpecs(raw, hexOf(ink), fontSize, none, none), first = own ? SHADOWS + ownLooks * OWN_SHADOWS : shadowCount;
  const specs = own && all.length > OWN_SHADOWS ? all.slice(0, OWN_SHADOWS) : all;
  for (let i = 0; i < specs.length; i++) {
    const parts = specs[i]!.split(" "), at = shadowTable + (first + i) * SHADOW;
    if (!own) shadowCount += 1;
    const dx = Number(parts[2] ?? "0"), dy = Number(parts[3] ?? "0"), blur = Number(parts[4] ?? "0"), spread = Number(parts[5] ?? "0"), inset = parts[1] === "1";
    mem.writeI32(at, H_DX, Math.round(dx * PX));
    mem.writeI32(at, H_DY, Math.round(dy * PX));
    mem.writeI32(at, H_BLUR, Math.round(blur * PX));
    mem.writeI32(at, H_SPREAD, Math.round(spread * PX));
    mem.writeI32(at, H_COLOR, colorIn(parts[6] ?? ""));
    mem.writeI32(at, H_INSET, inset ? 1 : 0);
    const reach = inset ? 0 : (Math.max(Math.abs(dx), Math.abs(dy)) + blur + spread) * PX;
    if (reach > shadowReach) shadowReach = Math.ceil(reach);
  }
  const made = specs.length === 0 ? 0 : first | (specs.length << 24);
  if (!own) shadowKeys.set(key, made);
  return made;
}

// A gradient depends on the size of its box, so the style keeps its text and each size in use has a record.
// GRADIENT: source, width, height in px * 16, spare; geometry (4 f32); kind, stops, 1 when it repeats (4 i32); 8 positions (f32); 8 colors.
// The geometry of a linear one is the direction and 1 / length; that of a radial one, the center and 1 / each radius, in device px; of
// one around a center, the center and where it starts, in turns.
export const GRADIENT = 112;
export const D_SOURCE = 0, D_WIDTH = 4, D_HEIGHT = 8, D_SHAPE = 16, D_KIND = 32, D_STOPS = 36, D_REPEATS = 40, D_AT = 48, D_COLORS = 80;
export const gradientTable = reserveRegion(1 << 20);
export const STOPS = 8;
interface GradientSource { raw: string; ink: string; fontSize: number }
const gradientSources: GradientSource[] = [{ raw: "", ink: "", fontSize: 0 }];
export let gradientCount = 1, gradientTurn = 0;
export const GRADIENTS = 128;
export function addGradient(raw: string, ink: number, fontSize: number): number {
  if (raw.indexOf("gradient(") < 0) return 0;
  const key = raw + "|" + ink + "|" + fontSize, known = gradientKeys.get(key);
  if (known !== undefined) return known;
  gradientSources.push({ raw, ink: hexOf(ink), fontSize });
  gradientKeys.set(key, gradientSources.length - 1);
  return gradientSources.length - 1;
}
export function gradientOf(source: number, width: number, height: number): number {
  for (let i = 1; i < gradientCount; i++) {
    const at = gradientTable + i * GRADIENT;
    if (mem.readI32(at, D_SOURCE) === source && mem.readI32(at, D_WIDTH) === width && mem.readI32(at, D_HEIGHT) === height) return i;
  }
  return 0;
}
let gradientScale = 1;
export function resetGradients(scale: number): void { gradientCount = 1; gradientScale = scale; }
export function readyGradients(scale: number): void { if (scale !== gradientScale) resetGradients(scale); }
// Measured apart from painting, since it reads text. Sizes are in px * SIZE_STEPS.
export const SIZE_STEPS = 16;
export function solveGradient(source: number, width: number, height: number): void {
  const from = gradientSources[source];
  if (from === undefined || gradientCount === GRADIENTS) return;
  gradientTurn += 1;
  const w = width / SIZE_STEPS, h = height / SIZE_STEPS, spec = ntuiWebBackgroundImageSpec(from.raw, w, h, [0, 0, 0, 0], from.ink, from.fontSize).split(" ");
  const at = gradientTable + gradientCount * GRADIENT, linear = spec[0] === "lg", around = spec[0] === "cg", start = linear ? 6 : 9;
  gradientCount += 1;
  mem.fill(at, 0, GRADIENT);
  mem.writeI32(at, D_SOURCE, source);
  mem.writeI32(at, D_WIDTH, width);
  mem.writeI32(at, D_HEIGHT, height);
  if (spec.length < start) return;
  const a = Number(spec[1] ?? "0");
  if (linear) {
    const angle = (a % 360) * Math.PI / 180, x = Math.sin(angle), y = -Math.cos(angle);
    mem.writeF32(at, D_SHAPE, x);
    mem.writeF32(at, D_SHAPE + 4, y);
    mem.writeF32(at, D_SHAPE + 8, 1 / Math.max((Math.abs(w * x) + Math.abs(h * y)) * gradientScale, 0.001));
  } else for (let i = 0; i < 4; i++) {
    const n = Number(spec[i + 1] ?? "0"), v = n * gradientScale;
    mem.writeF32(at, D_SHAPE + i * 4, i < 2 ? v : around ? n : 1 / Math.max(v, 0.001));
  }
  let count = Number(spec[start] ?? "0");
  if (count > STOPS) count = STOPS;
  mem.writeI32(at, D_KIND, linear ? 0 : around ? 2 : 1);
  mem.writeI32(at, D_STOPS, count);
  for (let i = 0; i < STOPS; i++) {
    const from = start + 1 + (i < count ? i : count - 1) * 2;
    mem.writeF32(at, D_AT + i * 4, Number(spec[from] ?? "0"));
    mem.writeI32(at, D_COLORS + i * 4, colorIn(spec[from + 1] ?? ""));
  }
  if (ntuiWebGradientRepeats(from.raw) && mem.readF32(at, D_AT + (count - 1) * 4) > mem.readF32(at, D_AT)) mem.writeI32(at, D_REPEATS, 1);
}

// TRANSFORM: a matrix as f32: a, b, c, d; the shift, in px and in parts of the width and height of the box: x0, xw, xh, y0, yw, yh; and T_GOING, 1 on the way.
export const TRANSFORM = 64, T_GOING = 40;
export const transformTable = reserveRegion(1 << 20);
const transformKeys: string[] = [""];
// A record of its own, for a style that is written again and again; every transform and shadow goes there until it is 0.
// The same record is of four shadows.
let ownLooks = 0;
const spareLooks: number[] = [];
export function newLooks(): number {
  const spare = spareLooks.pop();
  if (spare !== undefined) return spare;
  transformKeys.push("own");
  return transformKeys.length - 1;
}
export function freeLooks(record: number): void { if (record > 0) spareLooks.push(record); }
// With no style left there is no transform in use.
export function resetTransforms(): void { transformKeys.length = 1; spareLooks.length = 0; shadowKeys.clear(); shadowCount = 1; }
export function transformsFull(): boolean { return transformKeys.length > 16000 || shadowCount > SHADOWS - 768; }
export function keepLooksIn(record: number): void { ownLooks = record; }
export function lookRecord(): number { return ownLooks; }
export function addTransform(raw: string, origin: string, fontSize: number): number {
  if (raw === "" || raw === "none") return 0;
  const key = raw + "|" + origin + "|" + fontSize, known = ownLooks > 0 ? 0 : transformKeys.indexOf(key);
  if (known > 0) return known;
  if (ntuiWebTransformSpec(raw, origin, 0, 0, fontSize) === "") return 0;
  const record = ownLooks > 0 ? ownLooks : transformKeys.length, at = transformTable + record * TRANSFORM, base = ntuiWebTransformValues.slice();
  if (ownLooks === 0) transformKeys.push(key);
  ntuiWebTransformSpec(raw, origin, 1024, 0, fontSize);
  const wide = ntuiWebTransformValues.slice();
  ntuiWebTransformSpec(raw, origin, 0, 1024, fontSize);
  for (let i = 0; i < 4; i++) mem.writeF32(at, i * 4, base[i]!);
  mem.writeF32(at, T_GOING, 0);
  for (let i = 0; i < 2; i++) {
    mem.writeF32(at, 16 + i * 12, base[4 + i]!);
    mem.writeF32(at, 20 + i * 12, (wide[4 + i]! - base[4 + i]!) / 1024);
    mem.writeF32(at, 24 + i * 12, (ntuiWebTransformValues[4 + i]! - base[4 + i]!) / 1024);
  }
  return record;
}

// The way from a transform to another one, in numbers: an instant of it writes a record and reads no text.
// VALUES: four of each function, in the order of KINDS. Not KNOWN when only the matrix of the two goes from one to the other.
export interface TransformWay { from: number[]; to: number[]; kinds: number[]; middle: number[]; origin: string; fontSize: number; known: boolean }
const TRANSLATE = 1, SCALE = 2, ROTATE = 3, SKEW = 4;
export function transformWay(from: string, to: string, origin: string, fontSize: number): TransformWay {
  const way: TransformWay = { from: [], to: [], kinds: [], middle: [], origin, fontSize, known: false }, pair = ntuiWebMotionTfPair(from, to);
  if (pair === undefined) return way;
  const first = pair[0]!, last = pair[1]!;
  if (first.length !== last.length || first.length === 0) return way;
  for (let i = 0; i < first.length; i++) {
    const kind = first[i]!.type;
    if (kind !== last[i]!.type || kind > SKEW || !wayValues(first[i]!, fontSize, way.from) || !wayValues(last[i]!, fontSize, way.to)) return way;
    way.kinds.push(kind);
  }
  ntuiWebTransformOrigin(origin, 0, 0, fontSize);
  const x = ntuiWebTransformValues[4]!, y = ntuiWebTransformValues[5]!;
  ntuiWebTransformOrigin(origin, 1024, 1024, fontSize);
  way.middle.push(x, (ntuiWebTransformValues[4]! - x) / 1024, y, (ntuiWebTransformValues[5]! - y) / 1024);
  way.known = true;
  return way;
}
function wayValues(f: NtuiWebMotionTfFunction, fontSize: number, out: number[]): boolean {
  const turn = f.type === ROTATE || f.type === SKEW ? Math.PI / 180 : 1;
  if (f.type !== TRANSLATE) { out.push(f.num[0]! * turn, f.num[1]! * turn, 0, 0); return true; }
  for (let i = 0; i < 2; i++) {
    const px = ntuiWebTransformLength(f.text[i]!, 0, fontSize);
    if (Number.isNaN(px)) return false;
    out.push(px, (ntuiWebTransformLength(f.text[i]!, 1024, fontSize) - px) / 1024);
  }
  return true;
}
// Writes the transform at a part of the way, in the record of its own that is in use.
export function followWay(way: TransformWay, part: number): number {
  const at = transformTable + ownLooks * TRANSFORM, from = way.from, to = way.to;
  for (let i = 0; i < 10; i++) mem.writeF32(at, i * 4, i === 0 || i === 3 ? 1 : 0);
  mem.writeF32(at, T_GOING, 1);
  for (let f = 0; f < way.kinds.length; f++) {
    const k = f * 4, kind = way.kinds[f]!;
    const p = from[k]! + (to[k]! - from[k]!) * part, q = from[k + 1]! + (to[k + 1]! - from[k + 1]!) * part;
    const a = mem.readF32(at, 0), b = mem.readF32(at, 4), c = mem.readF32(at, 8), d = mem.readF32(at, 12);
    if (kind === TRANSLATE) {
      const u = from[k + 2]! + (to[k + 2]! - from[k + 2]!) * part, v = from[k + 3]! + (to[k + 3]! - from[k + 3]!) * part;
      mem.writeF32(at, 16, mem.readF32(at, 16) + a * p + c * u);
      mem.writeF32(at, 20, mem.readF32(at, 20) + a * q);
      mem.writeF32(at, 24, mem.readF32(at, 24) + c * v);
      mem.writeF32(at, 28, mem.readF32(at, 28) + b * p + d * u);
      mem.writeF32(at, 32, mem.readF32(at, 32) + b * q);
      mem.writeF32(at, 36, mem.readF32(at, 36) + d * v);
    } else if (kind === SCALE) writeMatrix(at, a * p, b * p, c * q, d * q);
    else if (kind === ROTATE) { const s = Math.sin(p), o = Math.cos(p); writeMatrix(at, a * o + c * s, b * o + d * s, c * o - a * s, d * o - b * s); }
    else { const x = Math.tan(p), y = Math.tan(q); writeMatrix(at, a + c * y, b + d * y, a * x + c, b * x + d); }
  }
  // It turns around its origin.
  const a = mem.readF32(at, 0), b = mem.readF32(at, 4), c = mem.readF32(at, 8), d = mem.readF32(at, 12), x = way.middle[0]!, xw = way.middle[1]!, y = way.middle[2]!, yh = way.middle[3]!;
  mem.writeF32(at, 16, mem.readF32(at, 16) + x - a * x - c * y);
  mem.writeF32(at, 20, mem.readF32(at, 20) + xw - a * xw);
  mem.writeF32(at, 24, mem.readF32(at, 24) - c * yh);
  mem.writeF32(at, 28, mem.readF32(at, 28) + y - b * x - d * y);
  mem.writeF32(at, 32, mem.readF32(at, 32) - b * xw);
  mem.writeF32(at, 36, mem.readF32(at, 36) + yh - d * yh);
  return ownLooks;
}
function writeMatrix(at: number, a: number, b: number, c: number, d: number): void {
  mem.writeF32(at, 0, a);
  mem.writeF32(at, 4, b);
  mem.writeF32(at, 8, c);
  mem.writeF32(at, 12, d);
}
