import { afterEach, beforeEach, expect, test } from "bun:test";
import { mem } from "native:mem";
import { Drawer, Stack, __ntui_set_root_redirect, back, dismissAll, openDrawer, replace, signal, toggleDrawer, type DrawerProps, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { nodeEnd } from "./compose";
import { RoutedPage, setRoutes } from "./routes";
import { POINTER_DOWN, POINTER_UP, Screen } from "./screen";
import { F_NONE, N_SPAN, N_TEXT, NODE, S_FLAGS, styleOf } from "./tables";
import { textContent } from "./text";
import { addressOf } from "./tree";

let clock = 0, screen: Screen, homes = 0;
const how = signal<DrawerProps>({}), count = signal(0);
const Layout = (): UINode => jsx(Drawer, { ...how.get(), children: [
  jsx(Drawer.Screen, { name: "index", options: { title: "Home", headerRight: () => `n${count.get()};` } }), jsx(Drawer.Screen, { name: "about", options: { title: "About", drawerLabel: "Us" } }),
] });
const Home = (): UINode => { homes += 1; return "home;"; };
const About = (): UINode => { const own = count.get(); return jsx("div", { children: [jsx(Stack.Screen, { options: { title: `About ${own}`, headerLeft: ({ canGoBack }) => `left ${own} ${canGoBack};` } }), "about;"] }); };
function shows(move?: () => void): string {
  move?.();
  screen.frame(clock += 500); screen.frame(clock += 500);
  let text = "", node = addressOf(screen.tree.places[0]!.node);
  while (node < nodeEnd()) {
    if ((mem.readI32(styleOf(node), S_FLAGS) & F_NONE) !== 0) { node += mem.readI32(node, N_SPAN) * NODE; continue; }
    const words = mem.readI32(node, N_TEXT);
    if (words !== 0) text += textContent[words] ?? "";
    node += NODE;
  }
  return text;
}
const tap = (x: number, y: number) => (): void => { screen.pointer(POINTER_DOWN, 1, x, y, clock, true); screen.pointer(POINTER_UP, 1, x, y, clock, true); };
const HOME = "\u2630Homen0;home;", LIST = "HomeUs", ABOUT = "left 0 false;About 0about;";
function open(props: DrawerProps): void {
  how.set(props);
  screen = new Screen(jsx(RoutedPage, {}), parse(".ntui-drawer-list { width: 120px } .ntui-drawer-item { height: 30px }"), 300, 400, 1);
}

beforeEach(() => {
  __ntui_set_root_redirect("");
  homes = 0;
  count.set(0);
  setRoutes([{ path: "/", layouts: [Layout], names: ["index"], page: Home }, { path: "/about", layouts: [Layout], names: ["about"], page: About }], "");
  dismissAll();
  replace("/");
});
afterEach(() => { dismissAll(); screen.tree.unmount(); setRoutes([{ path: "/", layouts: [], page: () => "" }], ""); replace("/"); });

test("the button of the header opens the list, and one in it goes to its screen", () => {
  open({});
  expect(shows()).toBe(HOME);
  expect(shows(tap(20, 24))).toBe(HOME + LIST);
  expect(shows(tap(40, 45))).toBe(ABOUT);
  expect(shows(() => back())).toBe(HOME);
  // The page behind was not made again.
  expect(homes).toBe(1);
});

test("what goes back closes the list, and so does a tap beside it", () => {
  open({});
  shows();
  expect(shows(openDrawer)).toBe(HOME + LIST);
  expect(shows(() => { expect(screen.closeModal()).toBe(true); })).toBe(HOME);
  expect(shows(toggleDrawer)).toBe(HOME + LIST);
  expect(shows(tap(250, 200))).toBe(HOME);
});

test("a permanent list is beside the page, with no button", () => {
  open({ drawerType: "permanent" });
  expect(shows()).toBe("Homen0;home;" + LIST);
  // At the left, though it is written after.
  expect(shows(tap(40, 45))).toBe(ABOUT + LIST);
});

test("the buttons of the header are those of the last time they were written", () => {
  open({});
  shows();
  expect(shows(() => count.set(1))).toBe(HOME.replace("n0", "n1"));
  expect(homes).toBe(1);
  shows(openDrawer);
  expect(shows(tap(40, 45))).toBe(ABOUT.replaceAll("0", "1"));
  expect(shows(() => count.set(2))).toBe(ABOUT.replaceAll("0", "2"));
});
