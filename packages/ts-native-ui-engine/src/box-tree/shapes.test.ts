// What a `clip-path` leaves of a box: where it is touched, what it costs, and what it does to who does not have one.
import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { reserveRegion } from "./memory";
import { QUAD } from "./paint";
import { rasterize } from "./raster";
import { Screen } from "./screen";
import { shapeKeys } from "./shapes";

const quads = reserveRegion(100 * QUAD), none = { width: 1, height: 1, data: new Uint8Array(1) };
function open(css: string, run: (screen: Screen, wide: (on: boolean) => void) => void): void {
  const wide = signal(false);
  const App = (): UINode => jsx("div", { id: "page", children: jsx("div", { className: wide.get() ? "box wide" : "box", children: jsx("div", { className: "in" }) }) });
  const screen = new Screen(jsx(App, {}), parse("#page{position:relative;width:200px;height:200px}.box{width:100px;height:60px;background:#f00}" + css), 200, 200, 1);
  screen.frame(1000);
  try { run(screen, (on) => { wide.set(on); screen.frame(2000); }); } finally { screen.tree.unmount(); }
}
function colorAt(screen: Screen, x: number, y: number): number[] {
  mem.fill(quads, 0, 100 * QUAD);
  const pixels = rasterize(quads, screen.paint(quads, 100), 200, 200, none, [255, 255, 255]), at = (y * 200 + x) * 4;
  return [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
}
const RED = [255, 0, 0], WHITE = [255, 255, 255];

test("what is cut is not touched, in the box and in what is placed by one around it", () => {
  const out = ".in{position:absolute;left:80px;top:20px;width:100px;height:20px}";
  open(out, (screen) => { expect(screen.at(150, 30)).toBe(screen.at(90, 30)); });
  open(out + ".box{clip-path:inset(10px 0 10px 20px)}", (screen) => {
    const page = screen.at(199, 199), box = screen.at(40, 30);
    expect([screen.at(10, 30), screen.at(40, 5), screen.at(150, 30)]).toEqual([page, page, page]);
    expect(box).not.toBe(page);
    expect([page, box]).not.toContain(screen.at(90, 30));
  });
});
test("a shape follows the size of its box and goes with its rule", () => {
  open(".wide{clip-path:circle(50% at right);width:160px}", (screen, wide) => {
    expect(colorAt(screen, 5, 30)).toEqual(RED);
    wide(true);
    // 50% of 160 x 60 is 60.4 px.
    expect([colorAt(screen, 95, 30), colorAt(screen, 102, 30), colorAt(screen, 150, 5)]).toEqual([WHITE, RED, RED]);
    wide(false);
    expect(colorAt(screen, 5, 30)).toEqual(RED);
  });
});
test("the same shape is kept once, and one that is not read leaves the one before", () => {
  const before = shapeKeys.length;
  open(".box{clip-path:inset(5px);clip-path:polygon(0 0,100% 0,0 100%);clip-path:ellipse(10px 20px)}.in{height:9px;clip-path:inset(5px)}", (screen) => {
    expect(shapeKeys.length).toBe(before + 1);
    expect([colorAt(screen, 2, 30), colorAt(screen, 20, 30)]).toEqual([WHITE, RED]);
  });
  open("", () => { expect(shapeKeys.length).toBe(before + 1); });
});
test("corners that do not fit shrink together", () => {
  // 40, 40, 20 and 0 px on a side of 60 are 30, 30, 15 and 0.
  const apart = (corners: string): string => { let out = ""; open(`.box{width:60px;height:100px;clip-path:inset(10px 0 0 round ${corners})}`, (screen) => { mem.fill(quads, 0, 100 * QUAD); out = rasterize(quads, screen.paint(quads, 100), 200, 200, none, [255, 255, 255]).join(); }); return out; };
  expect(apart("40px 40px 20px 0")).toBe(apart("30px 30px 15px 0"));
  expect(apart("40px 40px 20px 0")).not.toBe(apart("30px 30px 20px 0"));
});
