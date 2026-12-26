// The letters as their fonts have them: closed lines, straight or curved, that are drawn at the size and at the part of a px where each
// one falls. Written by `ts-native-ui-app/src/font-bake/outlines.ts`, that says how.
import "native:string";
import { mem } from "native:mem";
import { reserveRegion } from "./memory";

// A letter is a number: where it starts in the table of words. There it has how many contours, and each how many points and the points: x in
// 15 bits, whether it is on the line, y in 16.
const LETTERS = 1 << 16, letterTable = reserveRegion(LETTERS * 4), WORDS = 1 << 22, wordTable = reserveRegion(WORDS * 4);
let letterCount = 1, wordTop = 0;
// Puts the outlines of a face in the table, and returns the number of its first letter: the others follow in their order.
export function loadOutlines(text: string): number {
  const first = letterCount, length = text.byteLength;
  let i = 0, top = wordTop, letters = letterCount, contours = 0, points = 0, x = 0, y = 0, across = -1;
  while (i < length && top < WORDS && letters < LETTERS) {
    let value = 0, digit = text.byteAt(i) - 35, unit = 1;
    i += 1;
    while (digit >= 45) { value += (digit - 45) * unit; unit *= 45; digit = text.byteAt(i) - 35; i += 1; }
    value += digit * unit;
    if (points > 0) {
      if (across < 0) { across = value; continue; }
      x += (across & 2) !== 0 ? -((across >> 2) + 1) : across >> 2;
      y += (value & 1) !== 0 ? -((value >> 1) + 1) : value >> 1;
      mem.writeI32(wordTable, top * 4, (x & 32767) | ((across & 1) << 15) | (y << 16));
      across = -1;
      points -= 1;
    } else if (contours > 0) {
      mem.writeI32(wordTable, top * 4, value);
      points = value;
      contours -= 1;
    } else {
      mem.writeI32(letterTable, letters * 4, top);
      mem.writeI32(wordTable, top * 4, value);
      letters += 1;
      contours = value;
      x = 0;
      y = 0;
    }
    top += 1;
  }
  wordTop = top;
  letterCount = letters;
  return first;
}

// The box of the last one measured, in px from the pen on the baseline, with an empty px around the ink. A width of 0: there is none.
export let boxLeft = 0, boxTop = 0, boxWidth = 0, boxHeight = 0;
// SCALE: px in a unit of the face. SHIFT: how far to the right of a whole px the pen is.
export function measureOutline(letter: number, scale: number, shift: number): void {
  let at = wordTable + mem.readI32(letterTable, letter * 4) * 4, contours = mem.readI32(at, 0), left = 1 << 20, right = -left, low = left, high = right;
  while (contours > 0) {
    at += 4;
    for (let points = mem.readI32(at, 0); points > 0; points--) {
      at += 4;
      const word = mem.readI32(at, 0), x = (word << 17) >> 17, y = word >> 16;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < low) low = y;
      if (y > high) high = y;
    }
    contours -= 1;
  }
  if (left > right) { boxWidth = 0; boxHeight = 0; return; }
  boxLeft = Math.floor(left * scale + shift) - 1;
  boxTop = Math.floor(-high * scale) - 1;
  boxWidth = Math.ceil(right * scale + shift) + 1 - boxLeft;
  boxHeight = Math.ceil(-low * scale) + 1 - boxTop;
}

// LINE: x and y where it starts and where it ends, in px of the box (f32). SUMS: how much each px has to the left of it, a row at a time.
const LINE = 16, LINES = 1 << 15, SUMS = 1 << 19;
let lines = 0, sums = 0, texels = 0;
// Draws it in a box of WIDE by TALL px whose corner is LEFT and TOP px from the pen, one byte a px. Returns where, until the next one.
export function drawOutline(letter: number, scale: number, shift: number, left: number, top: number, wide: number, tall: number): number {
  if (lines === 0) { lines = reserveRegion(LINES * LINE); sums = reserveRegion(SUMS * 4); texels = reserveRegion(SUMS); }
  if ((wide + 2) * tall > SUMS) return texels;
  sumLines(flatten(letter, scale, shift - left, -top), wide + 2, tall);
  cover(wide, tall);
  return texels;
}
// The curves in lines. Returns how many.
function flatten(letter: number, scale: number, dx: number, dy: number): number {
  let at = wordTable + mem.readI32(letterTable, letter * 4) * 4, contours = mem.readI32(at, 0), to = lines;
  while (contours > 0) {
    at += 4;
    const first = at + 4, points = mem.readI32(at, 0);
    // The pen, and the control point that waits for the next one. The first point is on the line, and the contour ends there.
    let penX = 0, penY = 0, controlX = 0, controlY = 0, held = 0;
    for (let k = 0; k <= points; k++) {
      const word = mem.readI32(k < points ? first + k * 4 : first, 0), on = word & 32768, nextX = ((word << 17) >> 17) * scale + dx, nextY = dy - (word >> 16) * scale;
      if (k === 0) { penX = nextX; penY = nextY; continue; }
      if (held === 0 && on === 0) { controlX = nextX; controlY = nextY; held = 1; continue; }
      let steps = 1;
      const endX = on !== 0 ? nextX : (controlX + nextX) / 2, endY = on !== 0 ? nextY : (controlY + nextY) / 2, fromX = penX, fromY = penY;
      if (held !== 0) {
        // How far the curve goes from the line between its ends: a quarter of this, or less. So many lines leave less than a thirtieth of a px.
        const bend = Math.abs(fromX - 2 * controlX + endX) + Math.abs(fromY - 2 * controlY + endY);
        while (steps < 32 && steps * steps < bend * 8) steps += 1;
      }
      for (let n = 1; n <= steps && to < lines + LINES * LINE; n++) {
        const t = n / steps, u = 1 - t, x = held === 0 ? endX : u * u * fromX + 2 * u * t * controlX + t * t * endX, y = held === 0 ? endY : u * u * fromY + 2 * u * t * controlY + t * t * endY;
        mem.writeF32(to, 0, penX);
        mem.writeF32(to, 4, penY);
        mem.writeF32(to, 8, x);
        mem.writeF32(to, 12, y);
        to += LINE;
        penX = x;
        penY = y;
      }
      penX = endX;
      penY = endY;
      if (on !== 0) held = 0;
      else { controlX = nextX; controlY = nextY; }
    }
    at += points * 4;
    contours -= 1;
  }
  return (to - lines) / LINE;
}
// The exact area that each line takes from the px it goes through, and what it leaves to those on the right of them.
function sumLines(count: number, stride: number, tall: number): void {
  for (let n = 0; n < count; n++) {
    const line = lines + n * LINE, x0 = mem.readF32(line, 0), y0 = mem.readF32(line, 4), x1 = mem.readF32(line, 8), y1 = mem.readF32(line, 12);
    if (y0 === y1) continue;
    const down = y1 > y0, high = down ? y0 : y1, low = down ? y1 : y0, slope = (x1 - x0) / (y1 - y0);
    let x = down ? x0 : x1, y = Math.floor(high), from = high;
    while (y < low && y < tall) {
      const till = y + 1 < low ? y + 1 : low, part = till - from, after = x + slope * part, d = down ? part : -part;
      const l = x < after ? x : after, r = x < after ? after : x, first = Math.floor(l), last = Math.ceil(r), at = sums + (y * stride + first) * 4;
      if (last <= first + 1) {
        const right = d * ((x + after) / 2 - first);
        mem.writeF32(at, 0, mem.readF32(at, 0) + d - right);
        mem.writeF32(at, 4, mem.readF32(at, 4) + right);
      } else {
        // A px has all that went down before it, and of what goes down inside it the part on the right; less what the ones before it have.
        const steep = d / (r - l);
        let had = 0, sum = 0;
        for (let p = first; p < last; p++) {
          const enters = p > l ? p : l, leaves = p + 1 < r ? p + 1 : r, before = (enters - l) * steep, inside = (leaves - enters) * steep;
          const area = before + inside * (p + 1 - (enters + leaves) / 2) - had;
          mem.writeF32(at, sum, mem.readF32(at, sum) + area);
          had += area;
          sum += 4;
        }
        mem.writeF32(at, sum, mem.readF32(at, sum) + d - had);
      }
      x = after;
      y += 1;
      from = y;
    }
  }
}
// Leaves the sums at zero for the next one.
function cover(wide: number, tall: number): void {
  for (let y = 0; y < tall; y++) {
    const row = sums + y * (wide + 2) * 4, to = texels + y * wide;
    let sum = 0;
    for (let x = 0; x < wide; x++) {
      sum += mem.readF32(row, x * 4);
      mem.writeF32(row, x * 4, 0);
      const whole = sum < 0 ? -sum : sum;
      mem.writeU8(to, x, whole >= 1 ? 255 : Math.floor(whole * 255 + 0.5));
    }
    mem.writeF32(row, wide * 4, 0);
    mem.writeF32(row, wide * 4 + 4, 0);
  }
}
