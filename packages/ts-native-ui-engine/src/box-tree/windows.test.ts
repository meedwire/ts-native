import { afterEach, beforeEach, expect, test } from "bun:test";
import { mem } from "native:mem";
import { Stack, __ntui_set_root_redirect, back, canGoBack, dismissAll, openWindow, push, replace, signal, useParams, usePathname, useRouter, type AppWindow, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { openRoutesInWindows } from "@meedwire/ts-native-ui/route-windows";
import { PageAndWindows, openWindowsInPage } from "@meedwire/ts-native-ui/windows-in-page";
import { pageOfWindow, registerWindowHost, type OpenedWindow } from "@meedwire/ts-native-ui/windows";
import { parse } from "@meedwire/ts-native-ui-css";
import { nodeEnd } from "./compose";
import { RoutedPage, setRoutes } from "./routes";
import { KEY_ESCAPE, Screen } from "./screen";
import { N_H, N_TEXT, N_W, N_X, N_Y, NODE, PX } from "./tables";
import { textContent } from "./text";
import { addressOf } from "./tree";

let clock = 0;
function frame(screen: Screen): void { screen.frame(clock += 500); screen.frame(clock += 500); }
function wordsOf(screen: Screen): string {
  let text = "";
  for (let node = addressOf(screen.tree.places[0]!.node); node < nodeEnd(); node += NODE) { const at = mem.readI32(node, N_TEXT); if (at !== 0) text += (textContent[at] ?? "") + "|"; }
  return text;
}

test("where the system has one window, another one takes the whole screen over the page, and Esc closes it", () => {
  openWindowsInPage();
  const orders = signal(1), closed: string[] = [];
  const page = (): UINode => jsx("div", { children: ["page ", orders.get()] });
  const screen = new Screen(jsx(PageAndWindows, { page: jsx(page, {}) }), parse("div{height:20px}"), 300, 400, 1);
  frame(screen);
  const show = (name: string): AppWindow => openWindow((): UINode => jsx("div", { children: [name, " ", orders.get()] }), { onClose: () => { closed.push(name); } });
  const a = show("a"), b = show("b");
  frame(screen);
  const box = addressOf(screen.tree.tops[0]!.place.node);
  expect([N_X, N_Y, N_W, N_H].map((at) => mem.readI32(box, at) / PX)).toEqual([0, 0, 300, 400]);
  expect([a.isOpen, b.isOpen, screen.tree.tops.length]).toEqual([true, true, 2]);
  orders.set(2);
  frame(screen);
  expect(wordsOf(screen).split("2").length).toBe(4);
  screen.key(KEY_ESCAPE, 0);
  frame(screen);
  expect([a.isOpen, b.isOpen, screen.tree.tops.length, closed.join()]).toEqual([true, false, 1, "b"]);
  a.close();
  a.close();
  frame(screen);
  expect([a.isOpen, screen.tree.tops.length, closed.join()]).toEqual([false, 0, "b,a"]);
  screen.tree.unmount();
});

// A host as the one of a computer, that opens and closes when it is told to.
let opened: OpenedWindow[] = [], focused = 0;
const work: (() => void)[] = [];
function settle(): void { for (const one of work.splice(0)) one(); }
const inside = <T>(one: OpenedWindow, what: () => T): T => { one.around?.(true); try { return what(); } finally { one.around?.(false); } };
const signedIn = signal(true);
function Order(): UINode {
  const router = useRouter();
  later = (): void => router.push("/orders/9");
  return jsx("p", { children: ["order ", useParams()["id"] ?? "", " at ", usePathname()] });
}
let later = (): void => {};
const Layout = (): UINode => jsx(Stack, { screenOptions: { headerShown: false }, children: [
  jsx(Stack.Screen, { name: "index" }),
  jsx(Stack.Protected, { guard: signedIn.get(), children: jsx(Stack.Screen, { name: "orders/[id]", options: { presentation: "window", title: "Order", width: 480 } }) }),
] });
beforeEach(() => {
  __ntui_set_root_redirect("");
  opened = [];
  focused = 0;
  signedIn.set(true);
  registerWindowHost({
    open: (one) => { work.push(() => opened.push(one)); },
    close: (one) => { work.push(() => { opened = opened.filter((other) => other !== one); one.ended(); }); },
    focus: () => { focused += 1; },
  });
  setRoutes([{ path: "/", layouts: [Layout], names: ["index"], page: () => jsx("p", { children: "home" }) }, { path: "/orders/[id]", layouts: [Layout], names: ["orders/[id]"], page: Order }], "");
  dismissAll();
  replace("/");
});
afterEach(() => { setRoutes([{ path: "/", layouts: [], page: () => "" }], ""); dismissAll(); replace("/"); });

test('presentation: "window" opens the screen in a window with an address of its own', () => {
  const main = new Screen(jsx(RoutedPage, {}), parse(""), 300, 300, 1);
  frame(main);
  push("/orders/7");
  frame(main);
  // Nothing opens it: it is a page as any other.
  expect(wordsOf(main)).toContain("order |7");
  back();
  openRoutesInWindows();
  push("/orders/7");
  settle();
  frame(main);
  expect([opened.length, usePathname(), wordsOf(main), canGoBack()]).toEqual([1, "/", "home|", false]);
  const own = opened[0]!;
  expect([own.options.title, own.options.width]).toEqual(["Order", 480]);
  expect(inside(own, () => [usePathname(), useParams()["id"], canGoBack()])).toEqual(["/orders/7", "7", true]);
  const page = inside(own, () => new Screen(pageOfWindow(own), parse(""), 300, 300, 1));
  expect(inside(own, () => { frame(page); return wordsOf(page); })).toContain("order |7| at |/orders/7");
  // The same address does not open twice.
  push("/orders/7");
  settle();
  expect([opened.length, focused]).toEqual([1, 1]);
  // What the page kept goes on in its window, after an `await` too.
  later();
  settle();
  expect([opened.length, usePathname()]).toEqual([2, "/"]);
  // The first page of a window goes back to where it came from.
  inside(own, () => back());
  settle();
  expect([opened.length, own.isOpen]).toEqual([1, false]);
  // Who may not see it any more does not.
  signedIn.set(false);
  frame(main);
  settle();
  expect(opened.length).toBe(0);
  page.tree.unmount();
  main.tree.unmount();
});
