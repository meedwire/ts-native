import { afterEach, beforeEach, expect, test } from "bun:test";
import { mem } from "native:mem";
import { Stack, __ntui_set_root_redirect, back, canGoBack, dismissAll, dismissTo, getRouterState, push, replace, signal, useParams, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { loadSheet } from "./cascade";
import { nodeEnd } from "./compose";
import { RoutedPage, setRoutes } from "./routes";
import { StyleBook } from "./styles";
import { N_TEXT, NODE } from "./tables";
import { textContent } from "./text";
import { Tree, addressOf } from "./tree";

const signedIn = signal(false), page = (name: string) => (): UINode => jsx("p", { id: "page", children: name });
const Root = (): UINode => jsx(Stack, { screenOptions: { headerShown: false }, children: [
  jsx(Stack.Protected, { guard: signedIn.get(), children: [jsx(Stack.Screen, { name: "(app)" }), jsx(Stack.Screen, { name: "profile", options: { title: "Perfil", headerShown: true } })] }),
  jsx(Stack.Protected, { guard: !signedIn.get(), children: jsx(Stack.Screen, { name: "sign-in" }) }),
] });
const Inside = (): UINode => jsx(Stack, {});
const Profile = (): UINode => jsx("div", { children: [jsx(Stack.Screen, { options: { title: "Ana", headerShown: true } }), jsx("p", { id: "page", children: "profile" })] });

function wordsOf(tree: Tree): string {
  let text = "";
  for (let node = addressOf(tree.places[0]!.node); node < nodeEnd(); node += NODE) { const at = mem.readI32(node, N_TEXT); if (at !== 0) text += textContent[at] ?? ""; }
  return text;
}
function open(): { tree: Tree; go: (move?: () => void) => string; title: () => string } {
  signedIn.set(false);
  setRoutes([
    { path: "/", layouts: [Root, Inside], names: ["(app)", "index"], page: page("home") }, { path: "/orders", layouts: [Root, Inside], names: ["(app)", "orders"], page: page("orders") },
    { path: "/profile", layouts: [Root], names: ["profile"], page: Profile }, { path: "/sign-in", layouts: [Root], names: ["sign-in"], page: page("sign-in") },
  ], "");
  dismissAll();
  replace("/");
  const tree = new Tree(new StyleBook(loadSheet(parse(""), 300, 300), { width: 300, height: 300, rootFontSize: 16, time: 0 }), 300, 300);
  tree.mount(jsx(RoutedPage, {}));
  // The whole text: the arrow and the title of the header, and the page.
  const all = (): string => wordsOf(tree);
  const names = ["sign-in", "home", "orders", "profile"];
  const go = (move?: () => void): string => { move?.(); tree.update(); tree.layout(); return names.filter((name) => all().endsWith(name)).join(" "); };
  return { tree, go, title: () => names.reduce((text, name) => text.replace(name, ""), all()) };
}

// The history is one for the whole program: the next file starts at the first page.
beforeEach(() => __ntui_set_root_redirect(""));
afterEach(() => { setRoutes([{ path: "/", layouts: [], page: page("") }], ""); dismissAll(); replace("/"); });

test("a closed guard shows the open screen, and opening it shows the app", () => {
  const { tree, go } = open();
  try {
    expect(go()).toBe("sign-in");
    expect(go(() => push("/orders"))).toBe("sign-in");
    expect(canGoBack()).toBe(false);
    expect(go(() => signedIn.set(true))).toBe("home");
    expect(go(() => push("/orders"))).toBe("orders");
    expect(go(() => push("/profile"))).toBe("profile");
    expect(go(() => back())).toBe("orders");
    // What the guard closes leaves the history too.
    expect(go(() => signedIn.set(false))).toBe("sign-in");
    expect(getRouterState().stack).toEqual(["/sign-in"]);
  } finally { tree.unmount(); }
});

test("a header with the title of the layout or of the page, only where it was asked for", () => {
  const { tree, go, title } = open();
  try {
    go(() => signedIn.set(true));
    expect(title()).toBe("");
    go(() => push("/profile"));
    go();
    expect(title()).toBe("\u2039Ana");
    go(() => push("/orders"));
    expect(title()).toBe("");
  } finally { tree.unmount(); }
});

test("dismissTo goes back to a page behind, or takes the place of this one", () => {
  const { tree, go } = open();
  try {
    go(() => signedIn.set(true));
    go(() => push("/orders"));
    go(() => push("/profile"));
    expect(go(() => dismissTo("/orders"))).toBe("orders");
    expect(getRouterState().stack).toEqual(["/", "/orders"]);
    expect(go(() => dismissTo("/profile"))).toBe("profile");
    expect(getRouterState().stack).toEqual(["/", "/profile"]);
    expect(go(() => dismissAll())).toBe("home");
  } finally { tree.unmount(); }
});

test("a Stack that runs again alone still shows the page of its own layout", () => {
  const count = signal(0), Outer = (): UINode => jsx(Stack, {}), Part = (): UINode => jsx("div", { children: [String(count.get()), jsx(Stack, {})] }), Inner = (): UINode => jsx(Part, {});
  setRoutes([{ path: "/", layouts: [Outer, Inner], names: ["(in)", "index"], page: page("home") }, { path: "/orders", layouts: [Outer], names: ["orders"], page: page("orders") }], "");
  dismissAll();
  replace("/");
  const tree = new Tree(new StyleBook(loadSheet(parse(""), 300, 300), { width: 300, height: 300, rootFontSize: 16, time: 0 }), 300, 300);
  tree.mount(jsx(RoutedPage, {}));
  try {
    const text = (): string => { tree.update(); tree.layout(); return wordsOf(tree); };
    expect(text()).toBe("0home");
    count.set(1);
    expect(text()).toBe("1home");
    push("/orders");
    expect(text()).toBe("orders");
    back();
    expect(text()).toBe("1home");
  } finally { tree.unmount(); }
});

// What the page of an address was given, by the names in its path and in its query.
test("a param of any name gets to the page, with what it says decoded", () => {
  const seen: string[] = [], told = (): UINode => { const all = useParams(); seen.push(Object.keys(all).sort().map((name) => name + "=" + all[name]).join(" ")); return "x"; };
  setRoutes([{ path: "/", layouts: [], page: page("home") }, { path: "/terminal/[terminalId]", layouts: [], page: told }, { path: "/terminal/[terminalId]/orders/[id]", layouts: [], page: told }], "");
  dismissAll();
  replace("/");
  const tree = new Tree(new StyleBook(loadSheet(parse(""), 300, 300), { width: 300, height: 300, rootFontSize: 16, time: 0 }), 300, 300);
  tree.mount(jsx(RoutedPage, {}));
  const at = (address: string): string => { push(address); tree.update(); tree.layout(); return seen.splice(0).join("|"); };
  try {
    expect(at("/terminal/7")).toBe("terminalId=7");
    expect(at("/terminal/7/orders/Jo%C3%A3o")).toBe("id=João terminalId=7");
    expect(at("/terminal/a%2Fb?nome=Ana+Maria&cor%20viva=azul%26verde&vazio")).toBe("cor viva=azul&verde nome=Ana Maria terminalId=a/b vazio=");
    // The page is not told again of the same ones, and is of one that left.
    expect(at("/terminal/a%2Fb?nome=Ana+Maria&cor%20viva=azul%26verde&vazio=")).toBe("");
    expect(at("/terminal/a%2Fb?nome=Ana+Maria")).toBe("nome=Ana Maria terminalId=a/b");
    // One that is not well written stays as it is, and so does what was never encoded.
    expect(at("/terminal/100%?q=%E0%A4%A")).toBe("q=%E0%A4%A terminalId=100%");
    expect(at("/terminal/João?terminalId=outro")).toBe("terminalId=João");
  } finally { tree.unmount(); }
});

test("who changes the session and navigates in the same step gets to the page that was asked for", () => {
  const { tree, go } = open();
  try {
    const signIn = (then: () => void) => (): void => { signedIn.set(true); then(); };
    const { stack } = getRouterState();
    expect(go()).toBe("sign-in");
    expect(go(signIn(() => replace("/orders")))).toBe("orders");
    expect(getRouterState().stack).toEqual(["/orders"]);
    expect(go(() => { signedIn.set(false); replace("/sign-in"); })).toBe("sign-in");
    expect(getRouterState().stack).toEqual(["/sign-in"]);
    expect(go(signIn(() => push("/profile")))).toBe("profile");
    expect(getRouterState().stack).toEqual(["/profile"]);
    go(() => { signedIn.set(false); });
    expect(go(signIn(() => dismissTo("/orders")))).toBe("orders");
    // Closed by the new value: the page never shows.
    expect(go(() => { signedIn.set(false); push("/profile"); })).toBe("sign-in");
    expect(getRouterState().stack).toEqual(["/sign-in"]);
    expect(stack).toEqual(["/sign-in"]);
  } finally { tree.unmount(); }
});

test("a sign-in that no guard closes is left too, and another signal opens nothing", () => {
  const busy = signal(false), ran: string[] = [], told = (name: string) => (): UINode => { ran.push(name); busy.get(); return name; };
  const Open = (): UINode => jsx(Stack, { children: [jsx(Stack.Screen, { name: "sign-in" }), jsx(Stack.Screen, { name: "help" }), jsx(Stack.Protected, { guard: signedIn.get(), children: [jsx(Stack.Screen, { name: "index" }), jsx(Stack.Screen, { name: "orders" })] })] });
  signedIn.set(false);
  setRoutes(["index", "orders", "sign-in", "help"].map((name) => ({ path: name === "index" ? "/" : "/" + name, layouts: [Open], names: [name], page: told(name) })), "");
  dismissAll();
  replace("/sign-in");
  const tree = new Tree(new StyleBook(loadSheet(parse(""), 300, 300), { width: 300, height: 300, rootFontSize: 16, time: 0 }), 300, 300);
  tree.mount(jsx(RoutedPage, {}));
  const go = (move: () => void): string => { move(); tree.update(); tree.layout(); return ran.splice(0).join(" "); };
  try {
    expect(go(() => {})).toBe("sign-in");
    go(() => push("/help"));
    // As when nothing had changed: the first open one, over what was there.
    expect(go(() => { busy.set(true); push("/orders"); })).not.toContain("orders");
    expect(getRouterState().stack).toEqual(["/sign-in", "/help", "/sign-in"]);
    expect(go(() => { busy.set(false); replace("/orders"); })).not.toContain("orders");
    expect(getRouterState().stack).toEqual(["/sign-in", "/help", "/sign-in"]);
    expect(go(() => { signedIn.set(true); replace("/"); })).toBe("index");
    expect(getRouterState().stack).toEqual(["/sign-in", "/help", "/"]);
  } finally { tree.unmount(); }
});
