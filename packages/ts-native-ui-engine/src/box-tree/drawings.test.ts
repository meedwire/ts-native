import { afterAll, expect, test } from "bun:test";
import { clearTree } from "./compose";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import type { UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { reserveRegion } from "./memory";
import { Q_BITS, Q_GLYPH, Q_IMAGE, Q_RECT, QUAD } from "./paint";
import { pictureUploads, pictures } from "./pictures";
import { rasterize } from "./raster";
import { Screen } from "./screen";

// A page left open would show styles that another test starts over.
afterAll(() => { clearTree(); });

const W = 200, H = 200, SCALE = 2.75, quads = reserveRegion(4000 * QUAD);
const NO_SHEET = { width: 1, height: 1, data: new Uint8Array(1) };
interface Shot { count: number; kinds: Set<number>; at(x: number, y: number): number[] }
// What is on the screen at a scale, in device px. Only rects are looked at, so the sheet is not needed.
function shoot(screen: Screen, scale: number): Shot {
  screen.frame(16);
  const count = screen.paint(quads, 4000), kinds = new Set<number>(), wide = Math.round(W * scale), pixels = rasterize(quads, count, wide, Math.round(H * scale), NO_SHEET, [255, 255, 255]);
  for (let i = 0; i < count; i++) kinds.add(mem.readI32(quads + i * QUAD, Q_BITS) & 15);
  return { count, kinds, at: (x, y) => [...pixels.subarray((y * wide + x) * 4, (y * wide + x) * 4 + 3)] };
}
function drawing(id: string, size: number, children: UINode): UINode { return jsx("svg", { id, className: "art", width: size, height: size, viewBox: "0 0 100 100", children }); }
const square = (more: Record<string, string>): UINode => jsx("rect", { x: 10, y: 10, width: 80, height: 80, ...more });

test("a svg that scrolls is drawn once, whatever part of a pixel it moves by", () => {
  const before = pictures.length, page = jsx("div", { className: "box", children: [jsx("div", { className: "gap" }), drawing("s1", 37, jsx("circle", { cx: 50, cy: 50, r: 41, fill: "#123456" })), jsx("div", { className: "tall" })] });
  const screen = new Screen(page, parse(".box { height: 200px; overflow-y: auto; } .gap { height: 20.3px; } .art { display: block; } .tall { height: 900px; }"), W, H, SCALE);
  shoot(screen, SCALE);
  const picture = pictures[before]!, first = picture.covers[0]!;
  for (let i = 0; i < 20; i++) { screen.wheel(50, 50, 0, 0.77); shoot(screen, SCALE); }
  expect(picture.covers).toEqual([first]);
  expect([first.width, first.height]).toEqual([102, 102]);
});
test("a large svg in many colors is quads, not a texture", () => {
  const uploads = pictureUploads.length, page = drawing("s2", 200, [square({ fill: "#ff0000" }), jsx("rect", { x: 40, y: 40, width: 20, height: 20, fill: "#0000ff" })]);
  const shot = shoot(new Screen(page, parse(".art { display: block; }"), W, H, SCALE), SCALE);
  expect(pictureUploads.length).toBe(uploads);
  expect(shot.kinds.has(Q_IMAGE)).toBe(false);
  expect([shot.at(100, 100), shot.at(275, 275), shot.at(20, 20)]).toEqual([[255, 0, 0], [0, 0, 255], [255, 255, 255]]);
});
test("a rect on whole pixels is one quad without a mask", () => {
  const shot = shoot(new Screen(drawing("s3", 200, square({ fill: "#00ff00" })), parse(".art { display: block; }"), W, H, 1), 1);
  expect([shot.count, shot.kinds.has(Q_RECT), shot.kinds.has(Q_GLYPH)]).toEqual([1, true, false]);
});
test("currentColor and the opacity of a group reach the marks", () => {
  const css = ".art { display: block; color: #0000ff; }";
  const shape = shoot(new Screen(drawing("s4", 200, square({ fill: "currentColor", fillOpacity: "0.5" })), parse(css), W, H, 1), 1).at(100, 100);
  const group = shoot(new Screen(drawing("s5", 200, jsx("g", { opacity: "0.5", children: square({ fill: "currentColor" }) })), parse(css), W, H, 1), 1).at(100, 100);
  for (const color of [shape, group]) { expect(Math.abs(color[0]! - 127)).toBeLessThanOrEqual(1); expect(color[2]).toBe(255); }
});
