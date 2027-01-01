import { afterEach, beforeEach, expect, test } from "bun:test";
import { mem } from "native:mem";
import { Stack, __ntui_set_root_redirect, back, canGoBack, dismissAll, dismissTo, getRouterState, push, replace, signal, useParams, usePathname, type StackScreenOptions, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { PageAndModals, openRoutesInModals } from "@meedwire/ts-native-ui/route-modals";
import { parse } from "@meedwire/ts-native-ui-css";
import { nodeEnd } from "./compose";
import { RoutedPage, setRoutes } from "./routes";
import { KEY_ESCAPE, Screen } from "./screen";
import { N_H, N_TEXT, N_W, NODE, PX } from "./tables";
import { textContent } from "./text";
import { addressOf } from "./tree";

let clock = 0, homeRuns = 0;
const count = signal(0), signedIn = signal(true), options = signal<StackScreenOptions>({ presentation: "modal", title: "Order" });
const at = (name: string) => (): UINode => jsx("p", { children: `${name} ${useParams()["id"] ?? ""} at ${usePathname()} ${count.get()};` });
const Home = (): UINode => { homeRuns += 1; return at("home")(); };
const Inside = (props: { children: UINode }): UINode => jsx("section", { children: ["inside ", props.children] });
const Layout = (): UINode => jsx(Stack, { screenOptions: { headerShown: false }, children: [
  jsx(Stack.Screen, { name: "index" }), jsx(Stack.Screen, { name: "list" }),
  jsx(Stack.Protected, { guard: signedIn.get(), children: jsx(Stack.Screen, { name: "orders/[id]", options: options.get() }) }),
  jsx(Stack.Screen, { name: "deep", options: { presentation: "modal" } }),
] });
function wordsOf(screen: Screen): string {
  let text = "";
  for (let node = addressOf(screen.tree.places[0]!.node); node < nodeEnd(); node += NODE) { const words = mem.readI32(node, N_TEXT); if (words !== 0) text += textContent[words] ?? ""; }
  return text;
}
let screen: Screen;
function shows(move?: () => void): string { move?.(); screen.frame(clock += 500); screen.frame(clock += 500); return wordsOf(screen); }
const tops = (): number => screen.tree.tops.length;

openRoutesInModals();
beforeEach(() => {
  __ntui_set_root_redirect("");
  count.set(0);
  signedIn.set(true);
  options.set({ presentation: "modal", title: "Order" });
  setRoutes([
    { path: "/", layouts: [Layout], names: ["index"], page: Home }, { path: "/list", layouts: [Layout], names: ["list"], page: at("list") },
    { path: "/orders/[id]", layouts: [Layout], names: ["orders/[id]"], page: at("order") },
    { path: "/deep/one", layouts: [Layout, Inside], names: ["deep", "one"], page: at("one") }, { path: "/deep/two", layouts: [Layout, Inside], names: ["deep", "two"], page: at("two") },
  ], "");
  dismissAll();
  replace("/");
  screen = new Screen(jsx(PageAndModals, { page: jsx(RoutedPage, {}) }), parse(""), 300, 400, 1);
  shows();
});
afterEach(() => { dismissAll(); screen.tree.unmount(); setRoutes([{ path: "/", layouts: [], page: () => "" }], ""); replace("/"); });

test('presentation: "modal" opens the screen over the page, that stays as it was', () => {
  homeRuns = 0;
  expect(shows(() => push("/orders/7"))).toBe("home  at / 0;order 7 at /orders/7 0;");
  expect([homeRuns, tops(), canGoBack(), usePathname()]).toEqual([0, 1, true, "/orders/7"]);
  const box = addressOf(screen.tree.tops[0]!.place.node);
  expect([mem.readI32(box, N_W) / PX, mem.readI32(box, N_H) / PX]).toEqual([300, 400]);
  // Each reads its own address when it runs again.
  expect(shows(() => count.set(1))).toBe("home  at / 1;order 7 at /orders/7 1;");
  expect(shows(() => back())).toBe("home  at / 1;");
  expect([tops(), canGoBack(), usePathname()]).toEqual([0, false, "/"]);
});

test("Esc and the back of the system go back inside a modal, and then close it", () => {
  shows(() => push("/orders/7"));
  expect(shows(() => push("/list"))).toBe("home  at / 0;list  at /list 0;");
  expect(getRouterState().stack).toEqual(["/orders/7", "/list"]);
  expect(shows(() => screen.key(KEY_ESCAPE, 0))).toBe("home  at / 0;order 7 at /orders/7 0;");
  expect(shows(() => { screen.closeModal(); })).toBe("home  at / 0;");
});

test("one modal over another, and what leaves them all", () => {
  shows(() => push("/orders/7"));
  expect(shows(() => push("/orders/8"))).toBe("home  at / 0;order 7 at /orders/7 0;order 8 at /orders/8 0;");
  expect(shows(() => dismissTo("/orders/7"))).toBe("home  at / 0;order 7 at /orders/7 0;");
  shows(() => push("/orders/9"));
  expect(shows(() => dismissTo("/"))).toBe("home  at / 0;");
  shows(() => push("/list"));
  shows(() => push("/orders/7"));
  shows(() => push("/orders/8"));
  expect(shows(() => dismissAll())).toBe("home  at / 0;");
  expect([tops(), canGoBack()]).toEqual([0, false]);
});

test("replace puts a page in the place of the modal, and another modal in it", () => {
  shows(() => push("/orders/7"));
  expect(shows(() => replace("/orders/8"))).toBe("home  at / 0;order 8 at /orders/8 0;");
  expect(tops()).toBe(1);
  expect(shows(() => replace("/list"))).toBe("list  at /list 0;");
  expect([tops(), getRouterState().stack]).toEqual([0, ["/", "/list"]]);
});

test("a guard closes the modal it closes", () => {
  shows(() => push("/orders/7"));
  expect(shows(() => signedIn.set(false))).toBe("home  at / 0;");
  expect([tops(), usePathname()]).toEqual([0, "/"]);
});

test("a modal that a guard closes does not open because something else changed in the same step, and opens with its guard", () => {
  const ran: string[] = [], order = (): UINode => { ran.push("order"); return at("order")(); };
  setRoutes([{ path: "/", layouts: [Layout], names: ["index"], page: Home }, { path: "/orders/[id]", layouts: [Layout], names: ["orders/[id]"], page: order }], "");
  shows(() => signedIn.set(false));
  expect(shows(() => { count.set(1); push("/orders/7"); })).toBe("home  at / 1;");
  expect([ran.length, tops(), usePathname(), getRouterState().stack.join(" ")]).toEqual([0, 0, "/", "/"]);
  expect(shows(() => { signedIn.set(true); push("/orders/7"); })).toBe("home  at / 1;order 7 at /orders/7 1;");
  expect([ran.length, tops()]).toEqual([1, 1]);
});

test("a modal has the header it asks for, with what closes it", () => {
  options.set({ presentation: "modal", title: "Order", headerShown: true });
  shows();
  expect(shows(() => push("/orders/7"))).toBe("home  at / 0;‹Orderorder 7 at /orders/7 0;");
});

test("a modal has the layouts of its folder", () => {
  expect(shows(() => push("/deep/one"))).toBe("home  at / 0;inside one  at /deep/one 0;");
});

test("the header of a modal is of the screen it shows", () => {
  options.set({ presentation: "modal", title: "Order", headerShown: true });
  shows();
  shows(() => push("/orders/7"));
  expect(shows(() => push("/list"))).toBe("home  at / 0;list  at /list 0;");
});
