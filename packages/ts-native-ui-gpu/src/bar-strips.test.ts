import { afterEach, expect, test } from "bun:test";
import { AppBar } from "@meedwire/ts-native-ui/app-bar";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { QUAD } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { barStrips, type StrippedPage } from "./bar-strips.ts";

const CSS = "#page{display:flex;flex-direction:column;height:100vh;background:#fff}#top{height:48px;background:#4c1d95}#tabs{height:56px;background:#ff8000;margin-top:auto}#page.in{padding-top:10px}#side{position:fixed;left:0;top:0;width:50px;height:100%;background:#000}#ask::backdrop{background:#00000080}#clear::backdrop{background:none}";
const quads = reserveRegion(2 * QUAD);
const WHITE = { r: 1, g: 1, b: 1, a: 1 };
let open: Screen | undefined = undefined;
// 400 x 736 px at density 2, with a clock of 40 px above and a gesture line of 24 px below.
function shown(app: () => UINode, left = 0): Screen {
  open?.tree.unmount();
  const screen = new Screen(jsx(app, {}), parse(CSS), 400 - left / 2, 736, 2, false);
  screen.frame(0);
  open = screen;
  return screen;
}
const look = (screen: Screen, left = 0) => {
  const page: StrippedPage = { top: 80, width: 800 - left, height: 1472, outerWidth: 800, outerHeight: 1600, scale: 2, around: WHITE, above: WHITE, below: WHITE };
  return { strips: barStrips(page, screen, quads), above: page.above, below: page.below };
};
const color = (c: { r: number; g: number; b: number }): number[] => [c.r, c.g, c.b].map((part) => Math.round(part * 255));
const top = (): UINode => jsx(AppBar, { id: "top", children: "Title" }), tabs = (): UINode => jsx(AppBar, { id: "tabs", side: "bottom", children: "Tabs" });
afterEach(() => { open?.tree.unmount(); open = undefined; });

test("each bar goes on to its end of the window, and what the system writes there follows its color", () => {
  const { strips, above, below } = look(shown(() => jsx("div", { id: "page", children: [jsx(top, {}), jsx(tabs, {})] })));
  expect(strips).toEqual({ width: 800, height: 1600, above: 80, below: 48 });
  expect([color(above), color(below)]).toEqual([[76, 29, 149], [255, 128, 0]]);
});
test("a page with no bar, or with one that is not at its end, is as before", () => {
  expect(look(shown(() => jsx("div", { id: "page" })))).toEqual({ strips: undefined, above: WHITE, below: WHITE });
  expect(look(shown(() => jsx("div", { id: "page", className: "in", children: jsx(top, {}) }))).strips).toBe(undefined);
});
test("the bar comes and goes with what shows it, and the page keeps its place", () => {
  const has = signal(false), screen = shown(() => jsx("div", { id: "page", children: jsx(() => has.get() ? jsx(top, {}) : "", {}) }));
  expect(look(screen).strips).toBe(undefined);
  has.set(true);
  screen.frame(16);
  expect([look(screen).strips?.above, look(screen).strips?.below]).toEqual([80, 0]);
  has.set(false);
  screen.frame(32);
  expect(look(screen).strips).toBe(undefined);
});
test("what is behind a modal goes over the ends of the window too", () => {
  const { strips, above, below } = look(shown(() => jsx("div", { id: "page", children: [jsx(top, {}), jsx("dialog", { id: "ask", open: true, modal: true, children: "Hi" })] })));
  expect(strips).toEqual({ width: 800, height: 1600, above: 80, below: 48 });
  expect([color(above), color(below)]).toEqual([[38, 14, 74], [127, 127, 127]]);
});
test("what is over the bar does not take its color", () => {
  const { strips, above } = look(shown(() => jsx("div", { id: "page", children: [jsx(top, {}), jsx("div", { id: "side" }), jsx("dialog", { id: "clear", open: true, modal: true, children: "Hi" })] })));
  expect([strips?.above, color(above)]).toEqual([80, [76, 29, 149]]);
});
test("beside a page that the system covers at one side, the bar goes on too", () => {
  expect(look(shown(() => jsx("div", { id: "page", children: jsx(top, {}) }), 60), 60).strips?.above).toBe(80 + 96);
});
