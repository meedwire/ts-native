// The mouse on a scroll bar: it shows and grows when the mouse gets to it, goes where it is taken, and what is under it is not touched.
import { afterAll, expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { clearTree } from "./compose";
import { reserveRegion } from "./memory";
import { Q_FILL, QUAD } from "./paint";
import { POINTER_CANCEL, POINTER_DOWN, POINTER_MOVE, POINTER_UP, Screen } from "./screen";
import { PX } from "./tables";
import { P_ELEMENT, type Place } from "./tree";

// A page left open would show styles that another test starts over.
afterAll(() => { clearTree(); });

const quads = reserveRegion(4000 * QUAD), THUMB = 0xff010101;
let clock = 1000, clicks: string[] = [];
function frame(screen: Screen, after = 16): void { clock += after; screen.frame(clock); }
function named(screen: Screen, id: string): Place { return screen.tree.places.find((p) => p.kind === P_ELEMENT && p.element?.id === id)!; }
function mouse(screen: Screen, what: number, x: number, y: number): void { screen.pointer(what, 0, x, y, clock, true); frame(screen); }
// Left, top, width and height of the bar, or nothing. Its color is told to be one that nothing else has.
function bar(screen: Screen): number[] {
  const count = screen.paint(quads, 4000);
  for (let i = 0; i < count; i++) { const q = quads + i * QUAD; if ((mem.readI32(q, Q_FILL) & 0xffffff) === (THUMB & 0xffffff)) return [0, 4, 8, 12].map((at) => mem.readF32(q, at)); }
  return [];
}
const said = (name: string) => (): void => { clicks.push(name); };
// 1000 px of rows in 200, 300 px wide, 50 px from the top.
const CSS = "#list{position:relative;margin-top:50px;height:200px;overflow-y:auto;scrollbar-color:#010101 transparent} .row{height:50px} .row:active{background:#f00}";
function open(css = CSS, over?: UINode): Screen {
  clearTree();
  clicks = [];
  const rows = Array.from({ length: 20 }, (_, i) => jsx("div", { id: "r" + i, className: "row", onClick: said("r" + i), onPointerDown: said("down" + i) }));
  const screen = new Screen(jsx("div", { children: over === undefined ? jsx("div", { id: "list", children: rows }) : [jsx("div", { id: "list", children: rows }), over] }), parse(css), 300, 400, 1);
  frame(screen);
  return screen;
}

test("the bar is not there until the mouse gets to it, and goes away after it leaves", () => {
  const screen = open();
  expect(bar(screen)).toEqual([]);
  mouse(screen, POINTER_MOVE, 100, 100);
  expect(bar(screen)).toEqual([]);
  mouse(screen, POINTER_MOVE, 295, 200);
  expect(bar(screen)).toEqual([290, 52, 8, 39]);
  frame(screen, 5000);
  expect(bar(screen)).toEqual([290, 52, 8, 39]);
  mouse(screen, POINTER_MOVE, 100, 100);
  expect(bar(screen)).toEqual([294, 52, 4, 39]);
  frame(screen, 700); frame(screen, 700);
  expect(bar(screen)).toEqual([]);
  mouse(screen, POINTER_MOVE, 295, 200);
  mouse(screen, POINTER_CANCEL, 310, 200);
  frame(screen, 700); frame(screen, 700);
  expect(bar(screen)).toEqual([]);
});

test("it is dragged, even away from it, and what is below hears nothing", () => {
  const screen = open(), list = named(screen, "list");
  mouse(screen, POINTER_MOVE, 295, 60);
  mouse(screen, POINTER_DOWN, 295, 60);
  expect(list.y).toBe(0);
  // The thumb is 39.2 px long: 156.8 px of way for 800 px of rows.
  mouse(screen, POINTER_MOVE, 295, 60 + 78.4);
  expect(list.y / PX).toBeCloseTo(400, 0);
  mouse(screen, POINTER_MOVE, 20, 60 + 157);
  expect(list.y / PX).toBe(800);
  expect(bar(screen)).toEqual([290, 209, 8, 39]);
  mouse(screen, POINTER_MOVE, 20, 390);
  expect(list.y / PX).toBe(800);
  mouse(screen, POINTER_MOVE, 20, 60);
  expect(list.y).toBe(0);
  mouse(screen, POINTER_UP, 20, 60);
  expect(clicks).toEqual([]);
  // It was let go.
  mouse(screen, POINTER_MOVE, 20, 120);
  expect(list.y).toBe(0);
  mouse(screen, POINTER_DOWN, 20, 120); mouse(screen, POINTER_UP, 20, 120);
  expect(clicks).toEqual(["down1", "r1"]);
});

test("a click beside the thumb takes it there, and it can go on from there", () => {
  const screen = open(), list = named(screen, "list");
  mouse(screen, POINTER_MOVE, 295, 150);
  mouse(screen, POINTER_DOWN, 295, 150);
  expect(list.y / PX).toBeCloseTo((150 - 52 - 19.5) / 157 * 800, 0);
  mouse(screen, POINTER_MOVE, 295, 240);
  expect(list.y / PX).toBe(800);
  mouse(screen, POINTER_UP, 295, 240);
  expect(clicks).toEqual([]);
});

test("a finger, a box over the bar and a list without a bar take the touch as always", () => {
  const screen = open();
  screen.pointer(POINTER_DOWN, 1, 295, 60, clock, false); frame(screen);
  screen.pointer(POINTER_UP, 1, 295, 60, clock, false); frame(screen);
  expect(clicks).toEqual(["down0", "r0"]);
  const under = open(CSS + "#over{position:absolute;top:0;left:0;width:300px;height:400px}", jsx("div", { id: "over", onClick: said("over") }));
  mouse(under, POINTER_MOVE, 295, 60); mouse(under, POINTER_DOWN, 295, 60); mouse(under, POINTER_UP, 295, 60);
  expect(clicks).toEqual(["over"]);
  const none = open(CSS + "#list{scrollbar-width:none}");
  mouse(none, POINTER_MOVE, 295, 60); mouse(none, POINTER_DOWN, 295, 60); mouse(none, POINTER_UP, 295, 60);
  expect(clicks).toEqual(["down0", "r0"]);
});

test("the one along the bottom, and one that starts at the end", () => {
  const wide = open("#list{width:300px;height:200px;overflow-x:auto;scrollbar-color:#010101 transparent;display:flex} .row{width:60px;height:100px;flex-shrink:0}");
  mouse(wide, POINTER_MOVE, 10, 195); mouse(wide, POINTER_DOWN, 10, 195); mouse(wide, POINTER_MOVE, 290, 195);
  expect(named(wide, "list").x / PX).toBe(900);
  const back = open(CSS + "#list{display:flex;flex-direction:column-reverse} .row{flex-shrink:0}");
  mouse(back, POINTER_MOVE, 295, 240); mouse(back, POINTER_DOWN, 295, 240);
  expect(named(back, "list").y).toBe(0);
  mouse(back, POINTER_MOVE, 295, 60);
  expect(named(back, "list").y / PX).toBe(-800);
});
