import { afterAll, expect, test } from "bun:test";
import { clearTree } from "./compose";
import { mem } from "native:mem";
import { back, canGoBack, push, replace, resolveLinkPathname, signal, useParams, type UINode, type UIScrollEvent } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { FlatList } from "@meedwire/ts-native-ui-react-native";
import { parse } from "@meedwire/ts-native-ui-css";
import { RoutedPage, routeAt, setRoutes } from "./routes";
import { loadSheet } from "./cascade";
import { StyleBook } from "./styles";
import { POINTER_DOWN, POINTER_MOVE, POINTER_UP, Screen } from "./screen";
import { N_TEXT, PX } from "./tables";
import { textContent } from "./text";
import { P_ELEMENT, Tree, addressOf } from "./tree";

// A page left open would show styles that another test starts over.
afterAll(() => { clearTree(); });

test("the page follows the address and a shared layout stays", () => {
  // Other tests of the same process may have moved.
  replace("/orders");
  let layouts = 0;
  const seen: string[] = [], count = signal(0);
  const Layout = (props: { children: UINode }): UINode => { layouts += 1; return jsx("div", { children: props.children }); };
  const page = (name: string) => (): UINode => { seen.push(name + (useParams().id ?? "") + count.get()); return jsx("p", { children: name }); };
  setRoutes([
    { path: "/orders", layouts: [Layout], page: page("orders") }, { path: "/orders/[id]", layouts: [Layout], page: page("order") },
    { path: "/orders/new", layouts: [Layout], page: page("new") }, { path: "", layouts: [], page: page("none") },
  ], "/orders");
  const tree = new Tree(new StyleBook(loadSheet(parse(""), 300, 300), { width: 300, height: 300, rootFontSize: 16, time: 0 }), 300, 300);
  tree.mount(jsx(RoutedPage, {}));
  const go = (move: () => void): string => { move(); tree.update(); tree.layout(); return seen.splice(0).join(" "); };
  expect(go(() => {})).toBe("orders0");
  expect(go(() => push("/orders/7"))).toBe("order70");
  expect(go(() => push("/orders/8"))).toBe("order80");
  expect(go(() => push("/orders/new"))).toBe("new0");
  expect(go(() => replace("/nowhere"))).toBe("none0");
  expect(go(() => back())).toBe("order80");
  expect(layouts).toBe(2);
});

// A page of `height` px in a layout with a box that scrolls and a bar that scrolls by itself, for a window of 300 x 400.
const BOX = "#box{height:200px;overflow-y:auto} #bar{height:50px;overflow-y:auto} #bar div{height:500px}";
function pages(sheet: string, run: (screen: Screen, frame: () => void, at: () => number, named: (id: string) => number, told: string[]) => void): void {
  const told: string[] = [], Layout = (props: { children: UINode }): UINode => jsx("div", { children: [
    jsx("div", { id: "bar", children: jsx("div", {}) }),
    jsx("div", { id: "box", onScroll: (event: UIScrollEvent) => { told.push(String(event.scrollY)); }, children: props.children }),
  ] });
  const page = (height: number) => (): UINode => jsx("div", { style: { height }, children: String(height) });
  const rows = Array.from({ length: 200 }, (_, i) => i);
  replace("/a");
  while (canGoBack()) back();
  setRoutes([
    { path: "/a", layouts: [Layout], page: page(3000) }, { path: "/b", layouts: [Layout], page: page(2000) }, { path: "/c", layouts: [], page: page(2500) },
    { path: "/late", layouts: [Layout], page: () => jsx("div", { style: { height: late.get() } }) },
    { path: "/list", layouts: [], page: () => jsx(FlatList<number>, { style: { height: 300 }, data: rows, keyExtractor: (i: number) => String(i), renderItem: ({ item }: { item: number }) => jsx("div", { className: "row", style: { height: 40 + item % 3 * 10 }, children: "row " + item }) }) },
  ], "");
  replace("/a");
  let clock = 1000;
  const screen = new Screen(jsx(RoutedPage, {}), parse(sheet), 300, 400, 1), frame = (): void => { clock += 16; screen.frame(clock); };
  frame();
  const place = (id: string) => screen.tree.places.find((p) => p.kind === P_ELEMENT && p.element?.id === id);
  try { run(screen, frame, () => screen.tree.places[0]!.y / PX, (id) => (place(id)?.y ?? -PX) / PX, told); } finally { screen.tree.unmount(); }
}
const late = signal(1000);

test("a page opens at its beginning, and one that comes back is where it was left", () => {
  pages("", (screen, frame, at) => {
    screen.wheel(10, 300, 0, 700);
    frame();
    expect(at()).toBe(700);
    push("/b"); frame();
    expect(at()).toBe(0);
    screen.wheel(10, 300, 0, 300); frame();
    push("/c"); frame();
    expect(at()).toBe(0);
    back(); frame();
    expect(at()).toBe(300);
    back(); frame();
    expect(at()).toBe(700);
    // Opened again: from the beginning. The same page with another question stays.
    push("/b"); frame();
    expect(at()).toBe(0);
    screen.wheel(10, 300, 0, 120); frame();
    replace("/b?tab=2"); frame();
    expect(at()).toBe(120);
    replace("/a"); frame();
    expect(at()).toBe(0);
  });
});

test("the box of a layout that holds the page goes with it, and the rest of the layout stays", () => {
  pages(BOX, (screen, frame, at, named, told) => {
    screen.wheel(10, 100, 0, 500); screen.wheel(10, 20, 0, 60); frame();
    expect([at(), named("box"), named("bar")]).toEqual([0, 500, 60]);
    push("/b"); frame(); frame();
    expect([named("box"), named("bar")]).toEqual([0, 60]);
    push("/c"); frame();
    back(); back(); frame(); frame();
    expect(named("box")).toBe(500);
    expect(told).toEqual(["500", "0"]);
  });
});

test("a throw ends with its page, and what comes later is waited for until the person scrolls", () => {
  pages(BOX, (screen, frame, _at, named) => {
    late.set(1000);
    push("/late"); frame();
    screen.wheel(10, 100, 0, 600); frame();
    push("/a"); frame();
    late.set(300);
    back(); frame();
    expect(named("box")).toBe(100);
    late.set(1000); frame();
    expect(named("box")).toBe(600);
    push("/a"); frame();
    late.set(300);
    back(); frame();
    screen.wheel(10, 100, 0, -50); frame();
    late.set(1000); frame();
    expect(named("box")).toBe(50);
    for (let i = 0; i <= 10; i++) { screen.pointer(i === 0 ? POINTER_DOWN : POINTER_MOVE, 1, 10, 200 - i * 12, 5000 + i * 8, false); }
    screen.pointer(POINTER_UP, 1, 10, 80, 5088, false);
    expect(screen.moving === undefined).toBe(false);
    push("/b"); frame(); frame();
    expect([named("box"), screen.moving === undefined]).toEqual([0, true]);
  });
});

test("a long list comes back at the rows it showed", () => {
  pages("", (screen, frame) => {
    push("/list"); frame();
    const top = (): string => textContent[mem.readI32(addressOf(screen.at(10, 5)), N_TEXT)] ?? "";
    for (let i = 0; i < 20; i++) { screen.wheel(10, 100, 0, 200); frame(); }
    const before = top();
    expect(before.startsWith("row")).toBe(true);
    push("/a"); frame();
    back(); frame(); frame();
    expect(top()).toBe(before);
  });
});

test("a part with the very name comes before an open one, whatever the order of the files", () => {
  const paths = ["/", "/orders/[id]", "/orders/[id]/[tab]", "/orders/[id]/edit", "/orders/new", "/orders/new/[tab]", "/[a]/new"];
  for (const all of [paths, [...paths].reverse()]) {
    setRoutes(all.map((path) => ({ path, layouts: [], page: () => "" })), "");
    expect(["/orders/7", "/orders/new", "/orders/7/edit", "/orders/7/notes", "/orders/new/edit", "/x/new"].map((path) => routeAt(path).path))
      .toEqual(["/orders/[id]", "/orders/new", "/orders/[id]/edit", "/orders/[id]/[tab]", "/orders/new/[tab]", "/[a]/new"]);
  }
});

test("an address that starts from the page is the one the web has", () => {
  const from = (to: string): string => resolveLinkPathname(to, "/orders/7/edit");
  expect(["notes", "./notes", "../8", "../../menu", "../../../../menu", ".", "..", "/a/./b/../c?x=../y", "?tab=1", "/.well-known"].map(from))
    .toEqual(["/orders/7/notes", "/orders/7/notes", "/orders/8", "/menu", "/menu", "/orders/7", "/orders", "/a/c?x=../y", "/orders/7/edit?tab=1", "/.well-known"]);
});
