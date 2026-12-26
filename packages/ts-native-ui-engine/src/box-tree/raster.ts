// A software model of the program that draws the quads, for tests: what the GPU should put on the screen.
import { mem } from "native:mem";
import { sheetCovers } from "./pictures";
import { softCopy, Y_HEIGHT, Y_STEP, Y_WIDTH } from "./soften";
import { reserveRegion } from "./memory";
import { SYSTEM_WIDTH, systemColors, systemMasks } from "./system-letters";
import { COLOR_SOURCE, COPY, SHEET_WIDTH, SYSTEM_SOURCE, clearCopies, colorHeight, copyCount, copyTable, sheetHeight, sheetTurn } from "./ink";
import { D_AT, D_COLORS, D_KIND, D_SHAPE, D_STOPS, GRADIENT, gradientTable } from "./looks";
import { P_ALPHA, P_BLUR, P_COLOR, P_DX, P_DY, P_KIND, P_MORE, P_NUMBERS, STEP_BYTES, STEP_BLUR, STEP_MATRIX } from "./filters";
import { G_PATCH, PATCH, PATCH_BEHIND, PT_BOX, PT_COUNT, PT_KIND, PT_PAGE, PT_STEPS, Q_PATCH, TINT_CUT, patchTable, CUT, HOLE_CUT, cutCount, cutTable, QUAD, Q_BITS, Q_BOX, Q_EDGES, Q_FILL, Q_EMOJI, Q_GLYPH, Q_CHECK, Q_DASH, Q_DOTTED, Q_GRADIENT, Q_GROUP, Q_IMAGE, Q_LINE, Q_OVAL, Q_RECT, Q_RING, Q_SHADOW, Q_SHAPE, Q_STRIP, GROUP, MATRIX, M_CLIP, M_SHARP, SPACE, S_MATRIX, S_ROUND_MOVED, groupCount, groupTable, matrixTable, spaceTable } from "./paint";

// TURN: which sheet it is, for the one with the glyphs.
export interface Coverage { width: number; height: number; data: Uint8Array; turn?: number }
const limit = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

const longSide = (x: number, y: number): number => Math.sqrt(x * x + y * y);

// The distance to a box with corners of its own radii (tl, tr, br, bl), x and y.
function boxDistance(px: number, py: number, l: number, t: number, r: number, b: number, rx: number[], ry: number[]): number {
  const qx = Math.max(l - px, px - r), qy = Math.max(t - py, py - b);
  let d = longSide(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
  for (let i = 0; i < 4; i++) {
    const x = rx[i]!, y = ry[i]!, right = i === 1 || i === 2, low = i > 1;
    if (x <= 0 || y <= 0) continue;
    const dx = right ? px - (r - x) : l + x - px, dy = low ? py - (b - y) : t + y - py;
    if (dx <= 0 || dy <= 0) continue;
    if (x === y) { d = Math.max(d, longSide(dx, dy) - x); continue; }
    const k0 = longSide(dx / x, dy / y), k1 = longSide(dx / (x * x), dy / (y * y));
    d = Math.max(d, k0 * (k0 - 1) / Math.max(k1, 1e-6));
  }
  return d;
}
const soft = (d: number, blur: number): number => { const w = Math.max(blur, 0.5), t = limit((d + w) / (2 * w), 0, 1); return 1 - t * t * (3 - 2 * t); };

// The distance to a line from a to b.
function lineDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const k = limit(((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1);
  return longSide(px - ax - (bx - ax) * k, py - ay - (by - ay) * k);
}

// As `marksOf`, `alongRing` and `markDistance` of the shader.
function marksOf(long: number, wide: number, dotted: boolean, around: boolean): [number, number] {
  const mark = dotted ? wide : wide >= 3 ? wide * 2 : wide * 3, gap = dotted || wide >= 3 ? wide : wide * 2, open = around ? 0 : 1;
  if (!dotted && long <= mark * 2) return [long, long * 2];
  if (!around && long <= mark * 2 + gap) { const k = long / (mark * 2 + gap); return [mark * k, (mark + gap) * k]; }
  const few = Math.max(Math.floor((long + gap * open) / (mark + gap)), 1 + open), wider = (long - few * mark) / (few - open), closer = (long - (few + 1) * mark) / (few + 1 - open);
  return [mark, mark + (closer <= 0 || Math.abs(wider - gap) < Math.abs(closer - gap) ? wider : closer)];
}
function alongRing(px: number, py: number, l: number, t: number, r: number, b: number, rx: number[], ry: number[]): [number, number] {
  const [x0, x1, x2, x3] = [rx[0]!, rx[1]!, rx[2]!, rx[3]!], [y0, y1, y2, y3] = [ry[0]!, ry[1]!, ry[2]!, ry[3]!], arc = (x: number, y: number): number => (x + y) * Math.PI / 4, turn = (x: number, y: number): number => Math.atan2(x, y) * 2 / Math.PI;
  const top = r - l - x0 - x1, one = top + arc(x1, y1), two = one + b - t - y1 - y2 + arc(x2, y2), three = two + r - l - x2 - x3 + arc(x3, y3), long = three + b - t - y3 - y0 + arc(x0, y0);
  if (l + x0 > px && t + y0 > py && x0 > 0) return [long - arc(x0, y0) * turn((l + x0 - px) / x0, (t + y0 - py) / y0), long];
  if (px > r - x1 && t + y1 > py && x1 > 0) return [top + arc(x1, y1) * turn((px - r + x1) / x1, (t + y1 - py) / y1), long];
  if (px > r - x2 && py > b - y2 && x2 > 0) return [one + b - t - y1 - y2 + arc(x2, y2) * turn((py - b + y2) / y2, (px - r + x2) / x2), long];
  if (l + x3 > px && py > b - y3 && x3 > 0) return [two + r - l - x2 - x3 + arc(x3, y3) * turn((l + x3 - px) / x3, (py - b + y3) / y3), long];
  const least = Math.min(py - t, r - px, b - py, px - l);
  return [py - t === least ? px - l - x0 : r - px === least ? one + py - t - y1 : b - py === least ? two + r - x2 - px : three + b - y3 - py, long];
}
function markDistance(at: number, across: number, wide: number, marks: [number, number], dotted: boolean): number {
  const round = dotted && wide > 3, from = at - (round ? 0 : marks[0] / 2), near = Math.abs(from - Math.floor(from / marks[1] + 0.5) * marks[1]);
  return round ? longSide(near, across) - wide / 2 : near - marks[0] / 2;
}

// The glyph to soften, read from the memory of the engine.
let texels = 0;
// The sheet of the letters in color, four bytes a texel, the colors multiplied by alpha.
export let colorSheet: Coverage = { width: SHEET_WIDTH, height: 0, data: new Uint8Array(0) };
// Takes the glyphs that are still missing to the sheet.
export function fillSheet(sheet: Coverage, atlas: (face: number) => Coverage): Coverage {
  const out = sheet.turn === sheetTurn ? sheet : { width: SHEET_WIDTH, height: sheetHeight, data: new Uint8Array(SHEET_WIDTH * sheetHeight), turn: sheetTurn };
  if (colorSheet.turn !== sheetTurn || colorSheet.height !== colorHeight) colorSheet = { width: SHEET_WIDTH, height: colorHeight, data: new Uint8Array(SHEET_WIDTH * colorHeight * 4), turn: sheetTurn };
  for (let i = 0; i < copyCount; i++) {
    const at = copyTable + i * COPY, face = mem.readI32(at, 0), w = mem.readI32(at, 12);
    if (face === COLOR_SOURCE) {
      const first = systemColors + (mem.readI32(at, 8) * SYSTEM_WIDTH + mem.readI32(at, 4)) * 4;
      for (let y = 0; y < mem.readI32(at, 16); y++) for (let x = 0; x < w * 4; x++) colorSheet.data[((mem.readI32(at, 24) + y) * SHEET_WIDTH + mem.readI32(at, 20)) * 4 + x] = mem.readU8(first, y * SYSTEM_WIDTH * 4 + x);
      continue;
    }
    const cover = face < 0 ? sheetCovers[-1 - face] : undefined;
    if (cover !== undefined) {
      for (let y = 0; y < cover.down; y++) for (let x = 0; x < w; x++) out.data[(mem.readI32(at, 24) + y) * SHEET_WIDTH + mem.readI32(at, 20) + x] = mem.readU8(cover.address, y * w + x);
      continue;
    }
    if (face === SYSTEM_SOURCE) {
      const first = systemMasks + mem.readI32(at, 8) * SYSTEM_WIDTH + mem.readI32(at, 4), blurred = mem.readI32(at, Y_STEP) > 0, cells = blurred ? softCopy(at, first, SYSTEM_WIDTH) : first, stride = blurred ? w : SYSTEM_WIDTH;
      for (let y = 0; y < mem.readI32(at, 16); y++) for (let x = 0; x < w; x++) out.data[(mem.readI32(at, 24) + y) * SHEET_WIDTH + mem.readI32(at, 20) + x] = mem.readU8(cells, y * stride + x);
      continue;
    }
    const from = atlas(face);
    if (mem.readI32(at, Y_STEP) > 0) {
      const wide = mem.readI32(at, Y_WIDTH), tall = mem.readI32(at, Y_HEIGHT);
      if (texels === 0) texels = reserveRegion(1 << 20);
      for (let y = 0; y < tall; y++) for (let x = 0; x < wide; x++) mem.writeU8(texels, y * wide + x, from.data[(mem.readI32(at, 8) + y) * from.width + mem.readI32(at, 4) + x]!);
      const soft = softCopy(at, texels, wide);
      for (let y = 0; y < mem.readI32(at, 16); y++) for (let x = 0; x < w; x++) out.data[(mem.readI32(at, 24) + y) * SHEET_WIDTH + mem.readI32(at, 20) + x] = mem.readU8(soft, y * w + x);
      continue;
    }
    for (let y = 0; y < mem.readI32(at, 16); y++) {
      const row = (mem.readI32(at, 8) + y) * from.width + mem.readI32(at, 4);
      out.data.set(from.data.subarray(row, row + w), (mem.readI32(at, 24) + y) * SHEET_WIDTH + mem.readI32(at, 20));
    }
  }
  clearCopies();
  return out;
}

// A texture of the page, rgba8 with the colors not multiplied by alpha.
export interface Texture { width: number; height: number; address: number }
export const textures: (Texture | undefined)[] = [];
function coverTexture(quad: number): Texture | undefined {
  for (let i = 0; i < cutCount; i++) if (mem.readI32(cutTable, i * CUT) === quad) return textures[mem.readI32(cutTable, i * CUT + 4)];
  return undefined;
}

// `area` is what is wanted of it, as x0, y0, x1, y1: the rest of the picture stays empty.
export function rasterize(quads: number, count: number, width: number, height: number, sheet: Coverage, clear: number[], area: number[] = [0, 0, width, height]): Uint8Array {
  const wide = area[2]! - area[0]!, size = wide * (area[3]! - area[1]!) * 4, out = new Uint8Array(width * height * 4), page = new Float32Array(size), pictures: (Picture | undefined)[] = [];
  const empty = (target: Float32Array): void => { for (let i = 0; i < target.length; i++) target[i] = i % 4 === 3 ? 1 : clear[i % 4]! / 255; };
  empty(page);
  // The groups first, the inner ones before those around them; each leaves out what is in the picture of another.
  for (let g = 0; g <= groupCount; g++) {
    const last = g === groupCount, at = groupTable + g * GROUP, patch = last ? 0 : mem.readI32(at, G_PATCH), box = patch === 0 ? area : boxOf(patchTable + (patch - 1) * PATCH);
    const target = last ? page : new Float32Array((box[2]! - box[0]!) * (box[3]! - box[1]!) * 4), from = last ? 0 : mem.readI32(at, 0), end = last ? count : mem.readI32(at, 4);
    if (patch !== 0 && mem.readI32(patchTable, (patch - 1) * PATCH + PT_PAGE) !== 0) empty(target);
    let n = from;
    while (n < end) {
      let skip = -1;
      for (let o = 0; o < g; o++) if (!isBehind(o) && mem.readI32(groupTable, o * GROUP) === n && mem.readI32(groupTable, o * GROUP + 4) > skip) skip = mem.readI32(groupTable, o * GROUP + 4);
      if (skip >= 0) n = skip;
      drawQuad(quads, n, target, box, sheet, pictures);
      n += 1;
    }
    pictures.push({ box, data: patch === 0 ? target : filtered(target, box, patchTable + (patch - 1) * PATCH) });
  }
  for (let i = 0; i < size; i++) out[((area[1]! + Math.floor(i / 4 / wide)) * width + area[0]!) * 4 + i % (wide * 4)] = Math.round(page[i]! * 255);
  return out;
}
// What a group left, and the part of the screen it has: rgba with the colors multiplied by alpha.
interface Picture { box: number[]; data: Float32Array }
function boxOf(patch: number): number[] {
  const l = mem.readI32(patch, PT_BOX), t = mem.readI32(patch, PT_BOX + 4);
  return [l, t, l + mem.readI32(patch, PT_BOX + 8), t + mem.readI32(patch, PT_BOX + 12)];
}
function isBehind(group: number): boolean {
  const patch = mem.readI32(groupTable, group * GROUP + G_PATCH);
  return patch !== 0 && mem.readI32(patchTable, (patch - 1) * PATCH + PT_KIND) === PATCH_BEHIND;
}
// A color through a step of a filter that is a matrix, in place.
function recolor(step: number, data: Float32Array, i: number): void {
  const a = data[i + 3]!, was = [data[i]!, data[i + 1]!, data[i + 2]!], less = mem.readF32(step, P_ALPHA);
  for (let k = 0; k < 3; k++) {
    const row = step + P_NUMBERS + k * 12;
    data[i + k] = limit(mem.readF32(row, 0) * was[0]! + mem.readF32(row, 4) * was[1]! + mem.readF32(row, 8) * was[2]! + mem.readF32(step, P_MORE + k * 4) * a, 0, a) * less;
  }
  data[i + 3] = a * less;
}
// The gaussian of the page itself. Out of the picture there is nothing, or its mirror.
function blurred(data: Float32Array, w: number, h: number, deviation: number, mirror: boolean): Float32Array {
  if (deviation <= 0) return data.slice();
  const reach = Math.ceil(deviation * 3), weights: number[] = [];
  let sum = 0;
  for (let i = -reach; i <= reach; i++) { const v = Math.exp(-i * i / (2 * deviation * deviation)); weights.push(v); sum += v; }
  let from = data;
  for (const across of [true, false]) {
    const to = new Float32Array(data.length), long = across ? w : h, other = across ? h : w, step = across ? 4 : w * 4, line = across ? w * 4 : 4;
    for (let o = 0; o < other; o++) for (let p = 0; p < long; p++) for (let i = -reach; i <= reach; i++) {
      let at = p + i;
      if (at < 0 || at >= long) {
        if (!mirror) continue;
        while (at < 0 || at >= long) at = at < 0 ? -1 - at : 2 * long - 1 - at;
      }
      const weight = weights[i + reach]! / sum, source = o * line + at * step, target = o * line + p * step;
      for (let k = 0; k < 4; k++) to[target + k] = to[target + k]! + from[source + k]! * weight;
    }
    from = to;
  }
  return from;
}
function filtered(data: Float32Array, box: number[], patch: number): Float32Array {
  const w = box[2]! - box[0]!, h = box[3]! - box[1]!, mirror = mem.readI32(patch, PT_KIND) === PATCH_BEHIND;
  let out = data;
  for (let n = 0; n < mem.readI32(patch, PT_COUNT); n++) {
    const step = patch + PT_STEPS + n * STEP_BYTES, kind = mem.readI32(step, P_KIND);
    if (kind === STEP_MATRIX) { for (let i = 0; i < out.length; i += 4) recolor(step, out, i); continue; }
    const soft = blurred(out, w, h, mem.readF32(step, P_BLUR), mirror);
    if (kind === STEP_BLUR) { out = soft; continue; }
    // The color under what makes the shadow, where it is moved to.
    const dx = mem.readF32(step, P_DX), dy = mem.readF32(step, P_DY), color = [0, 1, 2, 3].map((k) => mem.readU8(step, P_COLOR + k) / 255), over = out;
    const alpha = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? 0 : soft[(y * w + x) * 4 + 3]!);
    out = new Float32Array(data.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = Math.floor(x - dx), sy = Math.floor(y - dy), fx = x - dx - sx, fy = y - dy - sy, i = (y * w + x) * 4, less = 1 - over[i + 3]!;
      const a = ((alpha(sx, sy) * (1 - fx) + alpha(sx + 1, sy) * fx) * (1 - fy) + (alpha(sx, sy + 1) * (1 - fx) + alpha(sx + 1, sy + 1) * fx) * fy) * color[3]! * less;
      for (let k = 0; k < 4; k++) out[i + k] = over[i + k]! + (k === 3 ? 1 : color[k]!) * a;
    }
  }
  return out;
}
// The matrix that tints a quad, or 0.
function tintOf(quad: number): number {
  for (let i = 0; i < cutCount; i++) if (mem.readI32(cutTable, i * CUT) === quad) {
    const image = mem.readI32(cutTable, i * CUT + 4), patch = mem.readI32(cutTable, i * CUT + 8);
    return (image > 0 || image === TINT_CUT) && patch > 0 ? patchTable + (patch - 1) * PATCH + PT_STEPS : 0;
  }
  return 0;
}
function isHole(quad: number): boolean {
  for (let i = 0; i < cutCount; i++) if (mem.readI32(cutTable, i * CUT) === quad) return mem.readI32(cutTable, i * CUT + 4) === HOLE_CUT;
  return false;
}
function drawQuad(quads: number, n: number, out: Float32Array, area: number[], sheet: Coverage, pictures: (Picture | undefined)[]): void {
    const hole = isHole(n), tint = tintOf(n), tinted = new Float32Array(4), q = quads + n * QUAD, bits = mem.readI32(q, Q_BITS), kind = bits & 15, side = (bits >> 4) & 15;
    const l = mem.readF32(q, 0), t = mem.readF32(q, 4), w = mem.readF32(q, 8), h = mem.readF32(q, 12), r = l + w, b = t + h;
    const shape = [0, 1, 2, 3].map((i) => mem.readU16(q, Q_SHAPE + i * 2)), fill = [0, 1, 2, 3].map((i) => mem.readU8(q, Q_FILL + i)), line = [0, 1, 2, 3].map((i) => mem.readU8(q, Q_LINE + i));
    const edges = [0, 1, 2, 3].map((i) => mem.readU8(q, Q_EDGES + i)), shadow = [0, 1, 2, 3].map((i) => mem.readI16(q, Q_LINE + i * 2) / 8);
    const rx = shape.map((v) => v / 16), ry = rx.map((v) => ((bits & Q_OVAL) !== 0 ? v * h / w : v));
    const [bt, br, bb, bl] = [edges[0]!, edges[1]!, edges[2]!, edges[3]!];
    const ix = [rx[0]! - bl, rx[1]! - br, rx[2]! - br, rx[3]! - bl], iy = [ry[0]! - bt, ry[1]! - bt, ry[2]! - bb, ry[3]! - bb];
    const space = spaceTable + (bits >>> 16) * SPACE, clip = [0, 1, 2, 3].map((i) => mem.readF32(space, i * 4)), round = [4, 5, 6, 7].map((i) => mem.readF32(space, i * 4)), corners = [8, 9, 10, 11].map((i) => mem.readF32(space, i * 4)), matrix = matrixTable + mem.readF32(space, S_MATRIX) * MATRIX, [ma, mb, mc, md, mx, my] = [0, 4, 8, 12, 16, 20].map((i) => mem.readF32(matrix, i)) as [number, number, number, number, number, number];
    const moved = matrix !== matrixTable, sharp = mem.readF32(matrix, M_SHARP), size = ma * md - mb * mc, cover = (d: number): number => limit(0.5 - d * sharp, 0, 1), picture = kind === Q_GROUP || kind === Q_PATCH ? pictures[mem.readI32(q, Q_LINE)] : undefined, texture = kind === Q_IMAGE ? coverTexture(n) : undefined;
    const grow = kind === Q_SHADOW && side === 0 ? Math.max(shadow[3]!, 0) + shadow[2]! + 2 : 0, ox = grow > 0 ? shadow[0]! : 0, oy = grow > 0 ? shadow[1]! : 0;
    const L = l + ox - grow, T = t + oy - grow, R = r + ox + grow, B = b + oy + grow, sx = [L, R, L, R].map((v, i) => ma * v + mc * (i < 2 ? T : B) + mx), sy = [L, R, L, R].map((v, i) => mb * v + md * (i < 2 ? T : B) + my);
    const bounds = [0, 1, 2, 3].map((i) => mem.readF32(moved ? matrix + M_CLIP : space, i * 4)), soft1 = moved ? 1 : 0;
    const x0 = Math.max(Math.floor(Math.min(...sx)) - soft1, bounds[0]!, area[0]!), y0 = Math.max(Math.floor(Math.min(...sy)) - soft1, bounds[1]!, area[1]!), x1 = Math.min(Math.ceil(Math.max(...sx)) + soft1, bounds[2]!, area[2]!), y1 = Math.min(Math.ceil(Math.max(...sy)) + soft1, bounds[3]!, area[3]!);
    const g = gradientTable + ((bits >> 9) & 127) * GRADIENT;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const px = moved ? (md * (x + 0.5 - mx) - mc * (y + 0.5 - my)) / size : x + 0.5, py = moved ? (ma * (y + 0.5 - my) - mb * (x + 0.5 - mx)) / size : y + 0.5, room = moved && kind !== Q_GLYPH && kind !== Q_EMOJI ? 1 / sharp : 0;
      // The rule of the GPU: a pixel on the right or the bottom edge is not in.
      if (px < L - room || px >= R + room || py < T - room || py >= B + room) continue;
      if (moved && (px < clip[0]! || py < clip[1]! || px > clip[2]! || py > clip[3]!)) continue;
      let c = [fill[0]!, fill[1]!, fill[2]!], a = fill[3]! / 255;
      if (kind === Q_BOX) {
        if ((bt | br | bb | bl) !== 0) {
          const inner = cover(boxDistance(px, py, l + bl, t + bt, r - br, b - bb, ix, iy)), la = line[3]! / 255, sum = a * inner + la * (1 - inner);
          if (sum > 0) c = c.map((v, i) => (v * a * inner + line[i]! * la * (1 - inner)) / sum);
          a = sum;
        }
        a *= cover(boxDistance(px, py, l, t, r, b, rx, ry));
      } else if (kind === Q_RING) {
        const far = (d: number, wide: number): number => (wide > 0 ? d / wide : 1e9), sides = [far(py - t, bt), far(r - px, br), far(b - py, bb), far(px - l, bl)];
        if (sides.indexOf(Math.min(...sides)) !== side) continue;
        c = [line[0]!, line[1]!, line[2]!];
        a = line[3]! / 255 * Math.max(0, cover(boxDistance(px, py, l, t, r, b, rx, ry)) - cover(boxDistance(px, py, l + bl, t + bt, r - br, b - bb, ix, iy)));
      } else if (kind === Q_DASH) {
        const dotted = (bits & Q_DOTTED) !== 0;
        c = [line[0]!, line[1]!, line[2]!];
        a = line[3]! / 255;
        if ((bits & Q_STRIP) !== 0) {
          const flat = (side & 1) === 0, long = (flat ? w : h) + rx[0]! + rx[1]!, wide = flat ? h : w, along = (flat ? px - l : py - t) + rx[0]!, marks = marksOf(long, wide, dotted, false);
          const past = along - Math.floor(Math.floor(along / marks[1]) * marks[1] + 0.5);
          a *= dotted && wide <= 3 ? (past >= 0 && past < marks[0] ? 1 : 0) : cover(markDistance(along - (dotted ? wide / 2 : 0), (flat ? py - t : px - l) - wide / 2, wide, marks, dotted));
        } else {
          const wide = Math.max(bt, br, bb, bl), ml = l + bl / 2, mt = t + bt / 2, mr = r - br / 2, mb2 = b - bb / 2;
          const nx = [rx[0]! - bl / 2, rx[1]! - br / 2, rx[2]! - br / 2, rx[3]! - bl / 2].map((v) => Math.max(v, 0)), ny = [ry[0]! - bt / 2, ry[1]! - bt / 2, ry[2]! - bb / 2, ry[3]! - bb / 2].map((v) => Math.max(v, 0));
          const [along, long] = alongRing(px, py, ml, mt, mr, mb2, nx, ny), across = boxDistance(px, py, ml, mt, mr, mb2, nx, ny);
          a *= cover(Math.max(markDistance(along, across, wide, marksOf(long, wide, dotted, true), dotted), Math.abs(across) - wide / 2));
        }
      } else if (kind === Q_GLYPH) {
        const u = shape[0]! + (px - l) / w * (shape[2]! - shape[0]!) - 0.5, v = shape[1]! + (py - t) / h * (shape[3]! - shape[1]!) - 0.5, u0 = Math.floor(u), v0 = Math.floor(v), fu = u - u0, fv = v - v0;
        const texel = (i: number, j: number): number => sheet.data[limit(v0 + j, 0, sheet.height - 1) * sheet.width + limit(u0 + i, 0, sheet.width - 1)]!;
        a *= ((texel(0, 0) * (1 - fu) + texel(1, 0) * fu) * (1 - fv) + (texel(0, 1) * (1 - fu) + texel(1, 1) * fu) * fv) / 255;
      } else if (kind === Q_EMOJI) {
        const u = shape[0]! + (px - l) / w * (shape[2]! - shape[0]!) - 0.5, v = shape[1]! + (py - t) / h * (shape[3]! - shape[1]!) - 0.5, u0 = Math.floor(u), v0 = Math.floor(v), fu = u - u0, fv = v - v0;
        const texel = (i: number, j: number, k: number): number => colorSheet.data[(limit(v0 + j, 0, colorSheet.height - 1) * SHEET_WIDTH + limit(u0 + i, 0, SHEET_WIDTH - 1)) * 4 + k]!;
        const mixed = [0, 1, 2, 3].map((k) => (texel(0, 0, k) * (1 - fu) + texel(1, 0, k) * fu) * (1 - fv) + (texel(0, 1, k) * (1 - fu) + texel(1, 1, k) * fu) * fv), whole = mixed[3]!;
        if (whole <= 0) continue;
        c = mixed.map((v) => v * 255 / whole);
        a *= whole / 255;
      } else if (kind === Q_GRADIENT) {
        const at = [0, 1, 2, 3].map((i) => mem.readF32(g, D_SHAPE + i * 4)), stops = mem.readI32(g, D_STOPS), cx = px - (l + r) / 2, cy = py - (t + b) / 2;
        const p = mem.readI32(g, D_KIND) === 0 ? (cx * at[0]! + cy * at[1]!) * at[2]! + 0.5 : longSide((px - l - at[0]!) * at[2]!, (py - t - at[1]!) * at[3]!);
        const stop = (i: number): number[] => { const alpha = mem.readU8(g, D_COLORS + i * 4 + 3) / 255; return [0, 1, 2].map((k) => mem.readU8(g, D_COLORS + i * 4 + k) * alpha).concat(alpha); };
        let i = 0;
        while (i < stops - 1 && p >= mem.readF32(g, D_AT + (i + 1) * 4) - 0.00001) i += 1;
        const next = Math.min(i + 1, stops - 1), p0 = mem.readF32(g, D_AT + i * 4), p1 = mem.readF32(g, D_AT + next * 4), k = limit((p - p0) / Math.max(p1 - p0, 1e-6), 0, 1), s0 = stop(i), s1 = stop(next), m = s0.map((v, j) => v + (s1[j]! - v) * k);
        a = m[3]! * fill[3]! / 255;
        c = m[3]! > 0 ? [m[0]! / m[3]!, m[1]! / m[3]!, m[2]! / m[3]!] : [0, 0, 0];
        a *= cover(boxDistance(px, py, l, t, r, b, rx, ry));
      } else if (kind === Q_SHADOW) {
        const spread = side === 0 ? shadow[3]! : -shadow[3]!, own = cover(boxDistance(px, py, l, t, r, b, rx, ry)), sr = rx.map((v) => (v > 0 ? Math.max(v + spread, 0) : 0));
        const s = soft(boxDistance(px - shadow[0]!, py - shadow[1]!, l - spread, t - spread, r + spread, b + spread, sr, sr), shadow[2]!);
        a *= side === 0 ? s * (1 - own) : (1 - s) * own;
      } else if (kind === Q_CHECK) {
        const line2 = (ax: number, ay: number, bx: number, by: number): number => lineDistance(px, py, l + w * ax, t + h * ay, l + w * bx, t + h * by);
        a *= cover(Math.min(line2(0.24, 0.52, 0.42, 0.72), line2(0.42, 0.72, 0.77, 0.29)) - Math.min(w, h) * 0.085);
      } else if (kind === Q_IMAGE) {
        if (texture === undefined) continue;
        const u = (px - l) / w * texture.width - 0.5, v = (py - t) / h * texture.height - 0.5, u0 = Math.floor(u), v0 = Math.floor(v), fu = u - u0, fv = v - v0;
        const texel = (i: number, j: number, k: number): number => mem.readU8(texture.address, (limit(v0 + j, 0, texture.height - 1) * texture.width + limit(u0 + i, 0, texture.width - 1)) * 4 + k);
        const [cr, cg, cb, ca] = [0, 1, 2, 3].map((k) => (texel(0, 0, k) * (1 - fu) + texel(1, 0, k) * fu) * (1 - fv) + (texel(0, 1, k) * (1 - fu) + texel(1, 1, k) * fu) * fv) as [number, number, number, number];
        c = [cr, cg, cb];
        a *= ca / 255 * cover(boxDistance(px, py, l, t, r, b, rx, ry));
      } else if (kind === Q_GROUP || kind === Q_PATCH) {
        if (picture === undefined) continue;
        const at = ((y - area[1]!) * (area[2]! - area[0]!) + x - area[0]!) * 4, [left, top, right, bottom] = [picture.box[0]!, picture.box[1]!, picture.box[2]!, picture.box[3]!];
        if (x < left || y < top || x >= right || y >= bottom) continue;
        const from = ((y - top) * (right - left) + x - left) * 4, flat = mem.readF32(space, S_ROUND_MOVED) === 0;
        let k = kind === Q_PATCH && side === PATCH_BEHIND ? a * cover(boxDistance(px, py, l, t, r, b, rx, ry)) : a;
        if (kind === Q_PATCH && round[2]! > round[0]!) k *= cover(boxDistance(flat ? x + 0.5 : px, flat ? y + 0.5 : py, round[0]!, round[1]!, round[2]!, round[3]!, corners, corners));
        for (let i = 0; i < 4; i++) out[at + i] = out[at + i]! * (1 - picture.data[from + 3]! * k) + picture.data[from + i]! * k;
        continue;
      } else if (kind !== Q_RECT) continue;
      const flat = mem.readF32(space, S_ROUND_MOVED) === 0;
      if (round[2]! > round[0]!) a *= cover(boxDistance(flat ? x + 0.5 : px, flat ? y + 0.5 : py, round[0]!, round[1]!, round[2]!, round[3]!, corners, corners));
      if (a <= 0) continue;
      if (tint !== 0) {
        for (let k = 0; k < 4; k++) tinted[k] = k === 3 ? a : c[k]! / 255 * a;
        recolor(tint, tinted, 0);
        a = tinted[3]!;
        if (a <= 0) continue;
        c = [0, 1, 2].map((k) => tinted[k]! / a * 255);
      }
      const at = ((y - area[1]!) * (area[2]! - area[0]!) + x - area[0]!) * 4;
      for (let k = 0; k < 4; k++) out[at + k] = out[at + k]! * (1 - a) + (hole ? 0 : k === 3 ? 1 : c[k]! / 255) * a;
    }
}
