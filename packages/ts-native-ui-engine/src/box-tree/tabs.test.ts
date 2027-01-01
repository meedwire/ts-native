import { afterEach, beforeEach, expect, test } from "bun:test";
import { mem } from "native:mem";
import { Stack, Tabs, __ntui_set_root_redirect, back, canGoBack, dismissAll, getRouterState, push, replace, signal, useParams, usePathname, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { nodeEnd } from "./compose";
import { POINTER_DOWN, POINTER_UP, Screen } from "./screen";
import { RoutedPage, setRoutes } from "./routes";
import { F_NONE, N_SPAN, N_TEXT, NODE, PX, S_FLAGS, styleOf } from "./tables";
import { textContent } from "./text";
import { addressOf, type Place } from "./tree";

let clock = 0;
const runs: Record<string, number> = {}, signedIn = signal(true), other = signal(0);
const at = (name: string, height = 20) => (): UINode => {
  other.get();
  runs[name] = (runs[name] ?? 0) + 1;
  return jsx("div", { id: name, style: { height }, children: `${name} ${useParams()["id"] ?? ""} at ${usePathname()};` });
};
const Layout = (): UINode => jsx(Tabs, { screenOptions: { headerShown: false }, children: [
  jsx(Tabs.Screen, { name: "index", options: { title: "Home" } }), jsx(Tabs.Screen, { name: "orders", options: { title: "Orders", tabBarBadge: 3 } }),
  jsx(Tabs.Protected, { guard: signedIn.get(), children: jsx(Tabs.Screen, { name: "money", options: { title: "Money" } }) }), jsx(Tabs.Screen, { name: "hidden", options: { href: null } }),
] });
const Orders = (): UINode => jsx(Stack, { screenOptions: { headerShown: true }, children: [jsx(Stack.Screen, { name: "index", options: { title: "List" } }), jsx(Stack.Screen, { name: "[id]", options: { title: "One" } })] });
let screen: Screen;
function step(move?: () => void): void { move?.(); screen.frame(clock += 500); screen.frame(clock += 500); }
// What shows, without the boxes that are not there.
function shows(move?: () => void): string {
  step(move);
  let text = "", node = addressOf(screen.tree.places[0]!.node);
  while (node < nodeEnd()) {
    if ((mem.readI32(styleOf(node), S_FLAGS) & F_NONE) !== 0) { node += mem.readI32(node, N_SPAN) * NODE; continue; }
    const words = mem.readI32(node, N_TEXT);
    if (words !== 0) text += textContent[words] ?? "";
    node += NODE;
  }
  return text;
}
const BAR = "HomeOrders3Money";
const tap = (x: number, y: number): void => { screen.pointer(POINTER_DOWN, 1, x, y, clock, true); screen.pointer(POINTER_UP, 1, x, y, clock, true); };
const home = (): void => tap(50, 390), orders = (): void => tap(150, 390), money = (): void => tap(250, 390);
const pages = (): Place[] => screen.tree.places.filter((place) => place.element?.className === "ntui-tab-page");

beforeEach(() => {
  __ntui_set_root_redirect("");
  signedIn.set(true);
  for (const name of Object.keys(runs)) delete runs[name];
  setRoutes([
    { path: "/", layouts: [Layout], names: ["index"], page: at("home", 900) },
    { path: "/orders", layouts: [Layout, Orders], names: ["orders", "index"], page: at("orders") }, { path: "/orders/[id]", layouts: [Layout, Orders], names: ["orders", "[id]"], page: at("order") },
    { path: "/money", layouts: [Layout], names: ["money"], page: at("money") }, { path: "/hidden", layouts: [Layout], names: ["hidden"], page: at("hidden") },
    { path: "/out", layouts: [], names: [], page: at("out") },
  ], "");
  dismissAll();
  replace("/");
  screen = new Screen(jsx(RoutedPage, {}), parse(""), 300, 400, 1);
  step();
});
afterEach(() => { dismissAll(); screen.tree.unmount(); setRoutes([{ path: "/", layouts: [], page: () => "" }], ""); replace("/"); });

test("the bar changes the tab, and each stays as it was left", () => {
  expect(shows()).toBe("home  at /;" + BAR);
  expect(pages().length).toBe(1);
  expect(shows(orders)).toBe("Listorders  at /orders;" + BAR);
  shows(() => push("/orders/7"));
  expect(shows()).toBe("\u2039Oneorder 7 at /orders/7;" + BAR);
  const before = { ...runs };
  expect(shows(home)).toBe("home  at /;" + BAR);
  expect(shows(orders)).toBe("\u2039Oneorder 7 at /orders/7;" + BAR);
  // Nothing ran again.
  expect(runs).toEqual(before);
  // The tab that shows goes back to its first page.
  expect(shows(orders)).toBe("Listorders  at /orders;" + BAR);
});

test("back leaves the pages of a tab, then goes to the first one", () => {
  shows(orders);
  shows(() => push("/orders/7"));
  shows(money);
  expect(getRouterState().stack).toEqual(["/", "/money"]);
  expect(shows(() => back())).toBe("home  at /;" + BAR);
  expect(canGoBack()).toBe(false);
  expect(shows(orders)).toBe("\u2039Oneorder 7 at /orders/7;" + BAR);
  expect(shows(() => back())).toBe("Listorders  at /orders;" + BAR);
  expect(shows(() => back())).toBe("home  at /;" + BAR);
});

test("each tab keeps how far it was scrolled, and a page in it opens at its beginning", () => {
  const first = pages()[0]!;
  screen.tree.scrollTo(first, 0, 200 * PX);
  shows(orders);
  shows(home);
  expect(pages()[0]!.y / PX).toBe(200);
});

test("a push to another tab goes there and comes back", () => {
  expect(shows(() => push("/orders/7"))).toBe("Oneorder 7 at /orders/7;" + BAR);
  expect(shows(() => back())).toBe("home  at /;" + BAR);
});

test("a screen out of the bar, and a page out of the tabs", () => {
  expect(shows(() => push("/hidden"))).toBe("hidden  at /hidden;" + BAR);
  shows(orders);
  const before = { ...runs, out: 1 };
  expect(shows(() => push("/out"))).toBe("out  at /out;");
  expect(shows(() => back())).toBe("Listorders  at /orders;" + BAR);
  // The tabs were behind it, as they were.
  expect(pages().length).toBe(3);
  expect(runs).toEqual(before);
  // With nothing of them to go back to they are gone.
  dismissAll();
  shows(() => replace("/out"));
  expect(pages().length).toBe(0);
});

test("a guard takes a tab out, with what it had", () => {
  shows(money);
  shows(home);
  expect(pages().length).toBe(2);
  expect(shows(() => signedIn.set(false))).toBe("home  at /;HomeOrders3");
  expect(pages().length).toBe(1);
  shows(() => signedIn.set(true));
  shows(money);
  expect(shows(() => signedIn.set(false))).toBe("home  at /;HomeOrders3");
});

test("a tab that a guard closes does not open because something else changed in the same step, and opens with its guard", () => {
  shows(home);
  shows(() => signedIn.set(false));
  const before = getRouterState().stack.join(" "), words = shows();
  expect(shows(() => { other.set(other.get() + 1); push("/money"); })).toBe(words);
  expect(runs["money"]).toBe(undefined);
  expect(getRouterState().stack.join(" ")).toBe(before);
  expect(shows(() => { signedIn.set(true); push("/money"); })).toContain("money");
});

test("a page in another tab does not run while it does not show, nor when what it reads of the address changes for the others", () => {
  shows(orders);
  shows(() => push("/orders/7"));
  shows(home);
  const before = runs["order"];
  shows(() => push("/money"));
  shows(() => replace("/orders/9"));
  expect(runs["order"]).toBe((before ?? 0) + 1);
  shows(() => back());
  expect(shows()).toBe("home  at /;" + BAR);
  // With nothing changed, a frame has nothing to do.
  expect(screen.dirty).toBe(false);
});

test("what a page says of itself is for the closest header", () => {
  const Outer = (): UINode => jsx(Tabs, { screenOptions: { headerShown: true }, children: jsx(Tabs.Screen, { name: "orders", options: { title: "Orders" } }) });
  const Inner = (): UINode => jsx(Stack, { screenOptions: { headerShown: true } });
  const page = (): UINode => jsx("div", { children: [jsx(Stack.Screen, { options: { title: "Mine" } }), "page;"] });
  setRoutes([{ path: "/orders", layouts: [Outer, Inner], names: ["orders", "index"], page }], "");
  dismissAll();
  expect(shows(() => replace("/orders"))).toBe("OrdersMinepage;Orders");
});

test("back from a page out of the tabs finds each as far down as it was", () => {
  screen.tree.scrollTo(pages()[0]!, 0, 200 * PX);
  shows(() => push("/out"));
  shows(() => back());
  expect(pages()[0]!.y / PX).toBe(200);
  // One that did not show meanwhile.
  shows(orders);
  shows(() => push("/out"));
  shows(() => back());
  shows(home);
  expect(pages().map((one) => one.y / PX)).toContain(200);
});

test("a guard that closes the tab under a page takes it out, and back does not find it", () => {
  shows(money);
  shows(() => push("/out"));
  expect(shows(() => signedIn.set(false))).toBe("out  at /out;");
  expect(shows(() => back())).toBe("home  at /;HomeOrders3");
});
