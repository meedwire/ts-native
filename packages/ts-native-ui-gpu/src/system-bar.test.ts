import { afterEach, expect, test } from "bun:test";
import { AppBar, barOfApp } from "@meedwire/ts-native-ui/app-bar";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { QUAD } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { N_H, N_W, N_X, N_Y, PX } from "@meedwire/ts-native-ui-engine/box-tree/tables";
import { addressOf } from "@meedwire/ts-native-ui-engine/box-tree/tree";
import { mem } from "native:mem";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { barStrips, type StrippedPage } from "./bar-strips.ts";
import { watchSystemBar, type SystemBarPage } from "./system-bar.ts";

// The class is the one of a bar with things in it: it has a height and a padding.
const CSS = "#page{display:flex;flex-direction:column;gap:10px;height:100vh;background:#fff}#first{height:20px}.top{height:48px;padding:8px;border:1px solid red;background:#4c1d95}.pale{background:#fde68a}.half{background:#00000080}.none{color:red}" +
  ".turns{transition:background-color 100ms linear}@media (max-width:300px){.top{display:none}}";
const quads = reserveRegion(2 * QUAD), WHITE = { r: 1, g: 1, b: 1, a: 1 };
let open: Screen | undefined = undefined;
afterEach(() => { open?.tree.unmount(); open = undefined; barOfApp().painted = undefined; });

/** The window (`QuadWindow`) with no GPU: it looks at the bar only in a frame that would draw. */
function windowOf(app: () => UINode, width = 400) {
  const told: string[] = [], screen = new Screen(jsx(app, {}), parse(CSS), width, 700, 1, false);
  const page: SystemBarPage = {
    top: 0, width, height: 700, outerWidth: width, outerHeight: 700, scale: 1, around: WHITE, above: WHITE, below: WHITE, stale: true, strips: undefined,
    get light() { return this.above.r * 0.299 + this.above.g * 0.587 + this.above.b * 0.114 > 0.5; },
  };
  open = screen;
  watchSystemBar(page, ({ color, light, title }) => { told.push(`${color < 0 ? "system" : color.toString(16).padStart(6, "0")} ${light ? "dark" : "light"} ${title ?? "-"}`); });
  let now = 0;
  const frame = (): string[] => {
    if (screen.frame(now += 16)) page.stale = true;
    if (page.stale) { page.above = page.around; page.strips?.(page, screen, quads); page.stale = false; }
    return told.splice(0);
  };
  return { screen, page, frame };
}
const pageOf = (bar: () => UINode) => (): UINode => jsx("div", { id: "page", children: [jsx(bar, {}), jsx("div", { id: "first", onLayout: (): void => {} })] });

test("the bar of the system has the color and the title, and what is written on it can be read", () => {
  expect(windowOf(pageOf(() => jsx(AppBar, { system: true, title: "Orders", className: "top" }))).frame()).toEqual(["4c1d95 light Orders"]);
  expect(windowOf(pageOf(() => jsx(AppBar, { system: true, className: "pale" }))).frame()).toEqual(["fde68a dark -"]);
  // Over what the page has behind it, white.
  expect(windowOf(pageOf(() => jsx(AppBar, { system: true, className: "half" }))).frame()).toEqual(["7f7f7f light -"]);
  expect(windowOf(pageOf(() => jsx(AppBar, { system: true, title: "Only a name", className: "none" }))).frame()).toEqual(["system dark Only a name"]);
});
test("it takes no room of the page, whatever its class says", () => {
  const { screen, frame } = windowOf(pageOf(() => jsx(AppBar, { system: true, id: "bar", className: "top", style: { height: 30, marginTop: 5 } })));
  frame();
  const box = (id: string): number[] => { const n = addressOf(screen.tree.sized.find((place) => place.element?.id === id)!.node); return [N_X, N_Y, N_W, N_H].map((what) => mem.readI32(n, what) / PX); };
  expect([box("bar"), box("first")]).toEqual([[0, 0, 400, 0], [0, 0, 400, 20]]);
});
test("another color or another title is told once, and a page at rest tells nothing", () => {
  const title = signal("One"), name = signal("top"), has = signal(true);
  const { frame } = windowOf(pageOf(() => has.get() ? jsx(AppBar, { system: true, title: title.get(), className: name.get() }) : ""));
  expect([frame(), frame()]).toEqual([["4c1d95 light One"], []]);
  title.set("Two");
  expect([frame(), frame()]).toEqual([["4c1d95 light Two"], []]);
  name.set("pale");
  expect([frame(), frame()]).toEqual([["fde68a dark Two"], []]);
  has.set(false);
  expect([frame(), frame()]).toEqual([["system dark -"], []]);
});
test("a color that changes little by little is followed", () => {
  const name = signal("turns top"), { frame } = windowOf(pageOf(() => jsx(AppBar, { system: true, className: name.get() })));
  frame();
  name.set("turns pale");
  const seen = Array.from({ length: 12 }, frame).flat();
  expect(seen.length).toBeGreaterThan(3);
  expect(seen.at(-1)).toBe("fde68a dark -");
});
test("a frame does not look for the bar again, and one that CSS hides or shows is seen", () => {
  const { screen, page, frame } = windowOf(pageOf(() => jsx(AppBar, { system: true, title: "Orders", className: "top" })));
  frame();
  const { sized } = screen.tree;
  let looks = 0;
  Object.defineProperty(screen.tree, "sized", { configurable: true, get: () => { looks += 1; return sized; } });
  for (let i = 0; i < 3; i++) page.strips?.(page, screen, quads);
  expect(looks).toBe(0);
  Object.defineProperty(screen.tree, "sized", { configurable: true, writable: true, value: sized });
  screen.resize(200, 700, 1);
  expect([frame(), frame()]).toEqual([["system dark -"], []]);
  screen.resize(400, 700, 1);
  expect([frame(), frame()]).toEqual([["4c1d95 light Orders"], []]);
});
test("in a window that is a modal of the page (`openWindow` on a phone) a bar has its color behind the clock while that one is open", () => {
  for (const system of [true, false] as const) {
    const over = signal(false), own = (name: string) => jsx(AppBar, system ? { system, className: name } : { className: name });
    const app = (): UINode => jsx("div", { children: [own("top"), over.get() ? jsx("dialog", { open: true, modal: true, style: { width: "100%", height: "100%", maxWidth: "100%", maxHeight: "100%", margin: 0, padding: 0, borderWidth: 0 }, children: own("pale") }) : ""] });
    const screen = new Screen(jsx(app, {}), parse(CSS), 400, 736, 1, false), seen: number[] = [];
    open = screen;
    for (const [at, on] of [false, true, false].entries()) {
      over.set(on);
      screen.frame(at * 1000);
      const page: StrippedPage = { top: 40, width: 400, height: 736, outerWidth: 400, outerHeight: 800, scale: 1, around: WHITE, above: WHITE, below: WHITE };
      barStrips(page, screen, quads);
      seen.push(Math.round(page.above.r * 255));
    }
    // Not all of its red, 253: what is behind a modal darkens the strip of its own bar too (KNOWN_ISSUES 707).
    expect([seen[0], seen[1], seen[2]]).toEqual([76, 227, 76]);
    open.tree.unmount();
  }
});
test("one that is not shown, or a bar of the app beside it, leaves the one of the system alone", () => {
  expect(windowOf(pageOf(() => jsx(AppBar, { system: true, className: "top" })), 200).frame()).toEqual([]);
  open?.tree.unmount();
  expect(windowOf(() => jsx("div", { children: [jsx(AppBar, { children: "Mine" }), jsx(AppBar, { system: true, className: "top" })] })).frame()).toEqual([]);
});
test("on a phone the color goes on behind the clock, and nothing else changes", () => {
  const screen = new Screen(jsx(pageOf(() => jsx(AppBar, { system: true, title: "Orders", className: "top" })), {}), parse(CSS), 400, 736, 2, false);
  screen.frame(0);
  open = screen;
  const page: StrippedPage = { top: 80, width: 800, height: 1472, outerWidth: 800, outerHeight: 1600, scale: 2, around: WHITE, above: WHITE, below: WHITE };
  expect(barStrips(page, screen, quads)).toEqual({ width: 800, height: 1600, above: 80, below: 0 });
  expect([page.above.r, page.above.g, page.above.b].map((part) => Math.round(part * 255))).toEqual([76, 29, 149]);
});
