import { afterEach, expect, test } from "bun:test";
import { appWindow } from "@meedwire/ts-native-ui/app-window";
import { AppBar, WindowControls, registerBarHost, setBarRoom, setMaximized } from "@meedwire/ts-native-ui/app-bar";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { PART_CLOSE, PART_MAXIMIZE, PART_MINIMIZE, PART_MOVE, PART_PAGE, barPartAt } from "./bar-part.ts";

const CSS = "#page{display:flex;flex-direction:column}.ntui-app-bar{display:flex;height:40px}.ntui-window-controls{display:flex;margin-left:auto}.ntui-window-control{width:40px;padding:0;border:0}#menu{width:50px;padding:0;border:0}#title{width:60px}#word{width:50px}#body{height:100px}dialog{width:100px;height:60px}";
const told: string[] = [];
let open: Screen | undefined = undefined;
function shown(page: () => UINode): Screen {
  const screen = new Screen(jsx(page, {}), parse(CSS), 400, 300, 1, false);
  screen.frame(0);
  open = screen;
  return screen;
}
function host(controls: boolean): void {
  told.length = 0;
  registerBarHost({ shown: (on) => { told.push(on ? "on" : "off"); }, minimize: () => { told.push("min"); }, toggleMaximize: () => { told.push("max"); }, close: () => { told.push("close"); } }, controls);
}
const bar = (): UINode => jsx(AppBar, { className: "top", children: [
  jsx("button", { id: "menu", children: "Menu" }), jsx("b", { id: "title", children: "Title" }), jsx("div", { id: "word", onClick: () => {}, children: "x" }), jsx(WindowControls, {}),
] });
afterEach(() => { open?.tree.unmount(); open = undefined; setBarRoom(0, 0); setMaximized(false); });

test("the empty part of the bar and its text move the window, what is pressed does not", () => {
  host(true);
  const screen = shown(() => jsx("div", { id: "page", children: [jsx(bar, {}), jsx("div", { id: "body" })] }));
  const at = (x: number, y = 20): number => barPartAt(screen, x, y);
  expect([at(200), at(80), at(20), at(130), at(200, 80)]).toEqual([PART_MOVE, PART_MOVE, PART_PAGE, PART_PAGE, PART_PAGE]);
  expect([at(300), at(340), at(380)]).toEqual([PART_MINIMIZE, PART_MAXIMIZE, PART_CLOSE]);
});
test("under a modal the window still moves and closes, and the modal is of the page", () => {
  host(true);
  const screen = shown(() => jsx("div", { id: "page", children: [jsx(bar, {}), jsx("dialog", { open: true, modal: true, children: "Hi" })] }));
  expect([barPartAt(screen, 200, 20), barPartAt(screen, 380, 20), barPartAt(screen, 200, 150)]).toEqual([PART_MOVE, PART_CLOSE, PART_PAGE]);
});
test("what the system draws has its place, and then the bar has no buttons", () => {
  host(false);
  const screen = shown(() => jsx("div", { id: "page", children: jsx(bar, {}) }));
  setBarRoom(70, 0);
  screen.frame(16);
  expect([barPartAt(screen, 20, 20), barPartAt(screen, 90, 20), barPartAt(screen, 380, 20)]).toEqual([PART_MOVE, PART_PAGE, PART_MOVE]);
});
test("the window has its own bar back when the page has none", () => {
  host(true);
  const has = signal(true);
  const screen = shown(() => jsx("div", { id: "page", children: jsx(() => has.get() ? jsx(bar, {}) : "", {}) }));
  expect(told).toEqual(["on"]);
  has.set(false);
  screen.frame(16);
  expect(told.at(-1)).toBe("off");
  appWindow.minimize();
  appWindow.toggleMaximize();
  appWindow.close();
  expect(told.slice(-3)).toEqual(["min", "max", "close"]);
});
