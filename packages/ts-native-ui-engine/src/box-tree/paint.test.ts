import { afterAll, expect, test } from "bun:test";
import { clearTree } from "./compose";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { signal } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { SHEET_WIDTH, renewSheet, sheetHeight } from "./ink";
import { reserveRegion } from "./memory";
import { Q_BITS, Q_BOX, Q_EDGES, Q_FILL, Q_GLYPH, Q_LINE, Q_RECT, Q_SHAPE, QUAD, groupCount } from "./paint";
import { fillSheet, rasterize, type Coverage } from "./raster";
import { Screen } from "./screen";

// A page left open would show styles that another test starts over.
afterAll(() => { clearTree(); });

const W = 240, H = 260, quads = reserveRegion(100 * QUAD), one = reserveRegion(QUAD);
const sheet = { width: SHEET_WIDTH, height: sheetHeight, data: new Uint8Array(SHEET_WIDTH * sheetHeight) };
interface Box { l: number; t: number; w: number; h: number; radii: number[]; edges: number[]; fill: number[]; line: number[] }

// A box as the one quad it would be. What `paint` makes of it, however many quads, has to look the same.
function asOne(box: Box): Uint8Array {
  [box.l, box.t, box.w, box.h].forEach((v, i) => mem.writeF32(one, i * 4, v));
  box.radii.forEach((v, i) => mem.writeU16(one, Q_SHAPE + i * 2, v * 16));
  box.fill.forEach((v, i) => mem.writeU8(one, Q_FILL + i, v));
  box.line.forEach((v, i) => mem.writeU8(one, Q_LINE + i, v));
  box.edges.forEach((v, i) => mem.writeU8(one, Q_EDGES + i, v));
  mem.writeI32(one, Q_BITS, Q_BOX);
  return rasterize(one, 1, W, H, sheet, [255, 255, 255]);
}
const px = (v: number[]): string => v.map((n) => `${n}px`).join(" "), rgba = (c: number[]): string => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${c[3]! / 255})`;
function painted(box: Box, more = ""): { pixels: Uint8Array; kinds: number[] } {
  const css = `.box { position: absolute; box-sizing: border-box; left: ${box.l}px; top: ${box.t}px; width: ${box.w}px; height: ${box.h}px; border-radius: ${px(box.radii)}; border-style: solid; border-width: ${px(box.edges)}; border-color: ${rgba(box.line)}; background: ${rgba(box.fill)}; ${more} }`;
  const screen = new Screen(jsx("div", { className: "box" }), parse(css), W, H, 1);
  screen.frame(16);
  const count = screen.paint(quads, 100), kinds: number[] = [];
  for (let i = 0; i < count; i++) kinds.push(mem.readI32(quads + i * QUAD, Q_BITS) & 15);
  return { pixels: rasterize(quads, count, W, H, sheet, [255, 255, 255]), kinds };
}
function apart(a: Uint8Array, b: Uint8Array): number { let most = 0; for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i]! - b[i]!)); return most; }

const SOLID = [20, 90, 200, 255], CLEAR = [20, 90, 200, 120], LINE = [200, 40, 10, 255], NONE = [0, 0, 0, 0];
const boxes: Box[] = [];
for (const radii of [[0, 0, 0, 0], [12, 12, 12, 12], [40, 0, 7, 25], [0, 0, 30, 30]]) for (const edges of [[0, 0, 0, 0], [1, 1, 1, 1], [8, 2, 20, 5], [0, 3, 0, 0]]) for (const fill of [SOLID, CLEAR, NONE]) boxes.push({ l: 13, t: 17, w: 200, h: 220, radii, edges, fill, line: LINE });

test("a large box looks the same in pieces", () => {
  for (const box of boxes) {
    const { pixels, kinds } = painted(box);
    expect(apart(pixels, asOne(box)), JSON.stringify(box)).toBeLessThanOrEqual(1);
    if (box.fill === SOLID && box.radii[0] === 12) expect(kinds).toContain(Q_RECT);
  }
});
test("a small one is not cut", () => { expect(painted({ l: 5, t: 5, w: 90, h: 30, radii: [15, 15, 15, 15], edges: [1, 1, 1, 1], fill: SOLID, line: LINE }).kinds).toEqual([Q_BOX]); });
test("a frame costs only what it draws", () => {
  const { kinds } = painted({ l: 0, t: 0, w: 200, h: 220, radii: [10, 10, 10, 10], edges: [2, 2, 2, 2], fill: NONE, line: LINE });
  expect(kinds).toEqual([Q_RECT, Q_RECT, Q_BOX, Q_BOX]);
});
test("a side without a line has none of its color, on a turned box or around a corner", () => {
  const screen = new Screen(jsx("div", { children: [jsx("div", { className: "turned" }), jsx("div", { className: "round" })] }), parse("div div{position:absolute;width:20px;height:20px;border-bottom:4px solid #000000;background:#ffffff}.turned{left:20px;top:20px;transform:rotate(45deg)}.round{left:60px;top:20px;border-radius:10px}"), 100, 60, 1);
  screen.frame(1000);
  const pixels = rasterize(quads, screen.paint(quads, 100), 100, 60, { width: 1, height: 1, data: new Uint8Array(1) }, [255, 255, 255]);
  const darkest = (l: number, t: number, r: number, b: number): number => { let least = 255; for (let y = t; y < b; y++) for (let x = l; x < r; x++) least = Math.min(least, pixels[(y * 100 + x) * 4]!); return least; };
  expect([darkest(14, 10, 50, 28), darkest(58, 18, 82, 28)]).toEqual([255, 255]);
  expect([darkest(14, 30, 50, 50), darkest(58, 34, 82, 46)]).toEqual([0, 0]);
  screen.tree.unmount();
});
test("the pieces of a box fade without a picture of their own", () => {
  const box = { l: 13, t: 17, w: 200, h: 220, radii: [12, 12, 12, 12], edges: [0, 0, 0, 0], fill: SOLID, line: NONE }, { pixels } = painted(box, "opacity: 0.5;");
  expect(groupCount).toBe(0);
  expect(apart(pixels, asOne({ ...box, fill: [20, 90, 200, 128] }))).toBeLessThanOrEqual(1);
});

// The quads of a page: what each is, its color as rgba in hexadecimal and where it is.
function quadsOf(css: string, words: string): { kind: number; color: string; x: number; y: number }[] {
  const screen = new Screen(jsx("div", { className: "t", children: words }), parse(css), W, H, 1);
  screen.frame(16);
  return Array.from({ length: screen.paint(quads, 100) }, (_, i) => {
    const q = quads + i * QUAD, color = [0, 1, 2, 3].map((k) => mem.readU8(q, Q_FILL + k).toString(16).padStart(2, "0")).join("");
    return { kind: mem.readI32(q, Q_BITS) & 15, color, x: mem.readF32(q, 0), y: Math.round(mem.readF32(q, 4)) };
  });
}
test("the shadows of a text are behind all of it, the first one on top", () => {
  const got = quadsOf(".t { color: #010203; text-shadow: 3px 4px #ff0000, -2px 0 5px #0000ff; }", "ab");
  expect(got.map((q) => q.color)).toEqual(["0000ffff", "0000ffff", "ff0000ff", "ff0000ff", "010203ff", "010203ff"]);
  expect(got.every((q) => q.kind === Q_GLYPH)).toBe(true);
  expect(got[2]!.x - got[4]!.x).toBeCloseTo(3, 3);
  expect(got[2]!.y - got[4]!.y).toBeCloseTo(4, 3);
});
test("a word that is cut paints every letter once, each line from its start", () => {
  const got = quadsOf(".t { width: 60px; font-size: 16px; line-height: 20px; overflow-wrap: anywhere; }", "mmmmmmmmmm"), rows = [...new Set(got.map((q) => q.y))];
  expect(got.length).toBe(10);
  expect(rows.length).toBe(3);
  expect(new Set(rows.map((y) => got.find((q) => q.y === y)!.x)).size).toBe(1);
});
test("the spaces of pre-wrap move what comes after them", () => {
  const one = quadsOf(".t { white-space: pre-wrap; font-size: 16px; }", "a b"), three = quadsOf(".t { white-space: pre-wrap; font-size: 16px; }", "a   b");
  expect(three.length).toBe(one.length);
  expect(three.at(-1)!.x - one.at(-1)!.x).toBeGreaterThan(7);
});

test("the text of a button is in the middle of it, also when it comes in parts", () => {
  const css = ".b { display: block; box-sizing: border-box; width: 200px; height: 60px; padding: 0 10px; border: 0; background: #fff; color: #000; font-size: 15px; } .up { position: relative; top: 0; }";
  const drawn = (children: Parameters<typeof jsx>[1]["children"]): Uint8Array => {
    const screen = new Screen(jsx("button", { className: "b", children }), parse(css), W, H, 1), ink = { ...sheet, data: new Uint8Array(sheet.data.length).fill(255) };
    screen.frame(16);
    return rasterize(quads, screen.paint(quads, 100), W, H, ink, [255, 255, 255]);
  };
  const whole = drawn("Hide the map"), rows: number[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (whole[(y * W + x) * 4]! < 100) { rows.push(y); break; }
  expect(Math.abs((rows[0]! + rows[rows.length - 1]!) / 2 - 30)).toBeLessThan(3);
  expect(apart(whole, drawn(["Hide ", "the map"]))).toBe(0);
  expect(apart(whole, drawn(["Hide ", jsx("span", { className: "up", children: ["the ", jsx("span", { children: "map" })] })]))).toBe(0);
});

test("the dots under a text are as far from each other as they are wide, whatever is left at its end, as in Chrome", () => {
  for (const thick of [1, 2, 3]) for (const text of ["o", "of", "Line it", "a line that is longer"]) {
    const screen = new Screen(jsx("div", { children: jsx("span", { children: text }) }), parse(`div { font: 20px sans-serif; white-space: nowrap; color: transparent; text-decoration: underline dotted ${thick}px #000; }`), W, H, 1);
    screen.frame(16);
    const pixels = rasterize(quads, screen.paint(quads, 100), W, H, sheet, [255, 255, 255]), row = pixels.findIndex((v) => v === 0) / 4 | 0, y = Math.floor(row / W);
    const dark = Array.from({ length: W }, (_, x) => pixels[(y * W + x) * 4] === 0), end = dark.lastIndexOf(true) + 1;
    expect(end).toBeGreaterThan(thick);
    expect(dark.slice(0, end)).toEqual(Array.from({ length: end }, (_, x) => x % (thick * 2) < thick));
  }
});
test("a line thinner than a pixel is one pixel wherever it falls, as in Chrome", () => {
  for (const t of [10, 10.25, 10.5, 10.75]) for (const across of [false, true]) {
    const size = across ? "left: 5px; top: " + t + "px; width: 60px; height: 0.5px" : "left: " + t + "px; top: 5px; width: 0.5px; height: 60px";
    const screen = new Screen(jsx("div", { className: "line" }), parse(`.line { position: absolute; background-color: #171717; ${size} }`), W, H, 1);
    screen.frame(16);
    expect(screen.paint(quads, 100)).toBe(1);
    expect(mem.readF32(quads, across ? 12 : 8), `${t} ${across}`).toBe(1);
  }
});

test("a sheet that starts again has nothing of the one before between its letters", () => {
  const drawn = (words: string, old: Coverage): { pixels: Uint8Array; sheet: Coverage } => {
    const screen = new Screen(jsx("div", { className: "t", children: words }), parse(".t { position: absolute; left: 5.3px; top: 5.4px; font-size: 21px; line-height: 30px; color: #000; width: 220px; }"), W, H, 1);
    screen.frame(16);
    const count = screen.paint(quads, 100), filled = fillSheet(old);
    return { pixels: rasterize(quads, count, W, H, filled, [255, 255, 255]), sheet: filled };
  };
  renewSheet(false);
  const first = drawn("Lembrete enviado", { width: SHEET_WIDTH, height: sheetHeight, data: new Uint8Array(SHEET_WIDTH * sheetHeight) });
  renewSheet(false);
  const before = drawn("MWQ@#%&HKXZ", first.sheet);
  renewSheet(false);
  expect(apart(drawn("Lembrete enviado", before.sheet).pixels, first.pixels)).toBe(0);
});

test("a box that clips cuts the shadow and the outline of what fits in it", () => {
  const css = (ink: string): string => `.clip { position: absolute; left: 40px; top: 40px; width: 60px; height: 60px; overflow: hidden; } .in { width: 60px; height: 60px; } .in > div { width: 60px; height: 60px; ${ink} }`;
  const outside = (ink: string): number => {
    const screen = new Screen(jsx("div", { className: "clip", children: jsx("div", { className: "in", children: jsx("div", { children: "a" }) }) }), parse(css(ink)), W, H, 1);
    screen.frame(16);
    const pixels = rasterize(quads, screen.paint(quads, 100), W, H, sheet, [255, 255, 255]);
    let count = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x < 40 || x >= 100 || y < 40 || y >= 100) && pixels[(y * W + x) * 4]! < 255) count += 1;
    return count;
  };
  for (const ink of ["", "box-shadow: 0 0 0 6px #000", "box-shadow: 0 4px 12px #000", "outline: 5px solid #000", "text-shadow: -20px -20px 0 #000"]) expect(`${ink}: ${outside(ink)}`).toBe(`${ink}: 0`);
});

test("a shadow that comes after the first picture is cut too, and what comes back is not", () => {
  const ink = signal("bare"), css = ".clip { position: absolute; left: 40px; top: 40px; width: 60px; height: 60px; overflow: hidden; } .in, .bare, .dark { width: 60px; height: 60px; } .dark { box-shadow: 0 0 0 6px #000; }";
  const Inner = () => jsx("div", { className: ink.get() });
  const screen = new Screen(jsx("div", { className: "clip", children: jsx("div", { className: "in", children: jsx(Inner, {}) }) }), parse(css), W, H, 1);
  const outside = (): number => {
    screen.frame(16);
    const pixels = rasterize(quads, screen.paint(quads, 100), W, H, sheet, [255, 255, 255]);
    let count = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x < 40 || x >= 100 || y < 40 || y >= 100) && pixels[(y * W + x) * 4]! < 255) count += 1;
    return count;
  };
  expect(outside()).toBe(0);
  ink.set("dark");
  expect(outside()).toBe(0);
  ink.set("bare");
  expect(outside()).toBe(0);
});
