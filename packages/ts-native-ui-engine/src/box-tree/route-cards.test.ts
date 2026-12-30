import { afterEach, beforeEach, expect, test } from "bun:test";
import { Stack, Tabs, __ntui_set_root_redirect, back, dismissAll, push, replace, signal, useParams, usePathname, type StackScreenOptions, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { openRoutesInCards } from "@meedwire/ts-native-ui/route-cards";
import { parse } from "@meedwire/ts-native-ui-css";
import { RoutedPage, setRoutes } from "./routes";
import { Screen } from "./screen";
import { PX } from "./tables";
import { placeEveryElement, type Place } from "./tree";

// Those of `route-css.ts`, one after the other.
const css = `
  @keyframes ntui-in { from { transform: translateX(100%) } to { transform: translateX(0) } }
  @keyframes ntui-out { from { transform: translateX(0) } to { transform: translateX(100%) } }
  @keyframes ntui-stays { from { opacity: 1 } to { opacity: 1 } }
  .ntui-card { z-index: 1 }
  .ntui-card-out { z-index: 0 }
  .ntui-forth > .ntui-card-slide_from_right { animation: ntui-in 300ms linear }
  .ntui-back > .ntui-card-out.ntui-card-slide_from_right { animation: ntui-out 300ms linear both; z-index: 2 }
  .ntui-forth > .ntui-card-out.ntui-card { animation: ntui-stays 300ms }
  .ntui-holds > .ntui-card:first-child { animation: none; z-index: 0 }
  .long { height: 900px }`;
let clock = 0, screen: Screen;
const runs: Record<string, number> = {}, base = signal<StackScreenOptions>({ animation: "slide_from_right" });
const at = (name: string) => (): UINode => { runs[name] = (runs[name] ?? 0) + 1; return jsx("div", { className: "long", id: `${name}${useParams()["id"] ?? ""}`, children: usePathname() }); };
const Layout = (): UINode => jsx(Stack, { screenOptions: base.get(), children: [
  jsx(Stack.Screen, { name: "index" }), jsx(Stack.Screen, { name: "order/[id]", options: { title: "Order", headerShown: true } }), jsx(Stack.Screen, { name: "flat", options: { animation: "none" } }),
] });
const Bar = (): UINode => jsx(Tabs, { screenOptions: { headerShown: false } });
const frame = (after: number): void => { screen.frame(clock += after); };
const named = (id: string): Place[] => screen.tree.places.filter((place) => place.element?.id === id);
const bodies = (): Place[] => screen.tree.places.filter((place) => place.element?.className === "ntui-stack-page");
const hidden = (): boolean => screen.tree.isHidden(named("home")[0]!.node);
const cards = (): number => screen.tree.places.filter((place) => place.element?.className.startsWith("ntui-card ") === true).length;
function step(move: () => void): void { move(); frame(16); frame(16); }

beforeEach(() => {
  placeEveryElement(true);
  __ntui_set_root_redirect("");
  openRoutesInCards();
  for (const name of Object.keys(runs)) delete runs[name];
  base.set({ animation: "slide_from_right" });
  setRoutes([
    { path: "/", layouts: [Layout, Bar], names: ["index", "index"], page: at("home") }, { path: "/two", layouts: [Layout, Bar], names: ["index", "two"], page: at("two") },
    { path: "/order/[id]", layouts: [Layout], names: ["order/[id]"], page: at("order") }, { path: "/flat", layouts: [Layout], names: ["flat"], page: at("flat") },
  ], "");
  dismissAll();
  replace("/");
  screen = new Screen(jsx(RoutedPage, {}), parse(css), 300, 400, 1);
  frame(16); frame(500);
});
afterEach(() => { placeEveryElement(false); dismissAll(); screen.tree.unmount(); setRoutes([{ path: "/", layouts: [], page: () => "" }], ""); replace("/"); });

test("a page comes over the one before, that is gone when it is all over it", () => {
  step(() => push("/order/1"));
  expect([cards(), screen.tree.leaving.length, named("home").length]).toEqual([2, 0, 1]);
  step(() => push("/order/2"));
  // The first one is on its way out, under the second.
  expect([screen.tree.leaving.length, named("order1").length, named("order2").length]).toEqual([1, 0, 1]);
  frame(400); frame(16);
  expect(screen.tree.leaving.length).toBe(0);
  expect(cards()).toBe(2);
});

test("back takes it away over the one that comes back, where it was left", () => {
  step(() => push("/order/1"));
  frame(400); frame(16);
  screen.tree.scrollTo(bodies()[bodies().length - 1]!, 0, 120 * PX);
  step(() => push("/order/2"));
  // It leaves as it was.
  frame(400); frame(16);
  expect(bodies().map((one) => one.y / PX)).toEqual([0, 0]);
  step(() => back());
  expect(screen.tree.leaving.length).toBe(1);
  expect(bodies().map((one) => one.y / PX)).toEqual([0, 120]);
  frame(400); frame(16);
  expect([screen.tree.leaving.length, named("order1").length]).toEqual([0, 1]);
});

test("the tabs stay under it, and only go from the layout when it is all over them", () => {
  const before = runs["home"];
  step(() => push("/order/1"));
  expect(hidden()).toBe(false);
  frame(400); frame(16); frame(16);
  expect(hidden()).toBe(true);
  step(() => back());
  expect(hidden()).toBe(false);
  expect(runs["home"]).toBe(before);
});

test("no movement for a replace, nor for a page that says none", () => {
  step(() => push("/order/1"));
  frame(400); frame(16);
  step(() => replace("/order/2"));
  frame(16);
  expect([screen.tree.leaving.length, named("order2").length]).toEqual([0, 1]);
  step(() => back());
  frame(400); frame(16);
  step(() => push("/flat"));
  expect([screen.tree.leaving.length, hidden()]).toEqual([0, true]);
});

test("one after the other, faster than they move: only the last one is left", () => {
  step(() => push("/order/1"));
  step(() => push("/order/2"));
  step(() => replace("/order/3"));
  frame(400); frame(16);
  expect([screen.tree.leaving.length, named("order3").length]).toEqual([0, 1]);
  step(() => push("/order/4"));
  step(() => back());
  step(() => back());
  step(() => back());
  frame(16); frame(400); frame(16);
  expect([screen.tree.leaving.length, cards(), named("home").length, hidden()]).toEqual([0, 1, 1, false]);
});

test("without an animation there are no cards", () => {
  step(() => base.set({}));
  frame(16);
  expect(cards()).toBe(0);
});
