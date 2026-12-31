// The markers and numbers of a list: what Chrome shows, without a window.
import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { ntuiInputModelReset } from "../input/text-editing";
import { pagePosition } from "./out-of-flow";
import { reserveRegion } from "./memory";
import { QUAD } from "./paint";
import { kindOfNode } from "./restyle";
import { POINTER_MOVE, Screen } from "./screen";
import { B_ELEMENT, F_NONE, N_BITS, N_H, N_TEXT, N_UP, N_W, N_X, N_Y, NODE, PX, S_FLAGS, styleOf } from "./tables";
import { textContent } from "./text";
import { nodeEnd } from "./compose";
import { useLists } from "./ordinals";

useLists();
const quads = reserveRegion(4000 * QUAD);
let clock = 1000;
function frame(screen: Screen): void { clock += 16; if (screen.frame(clock)) screen.paint(quads, 4000); }
function open(app: () => UINode, css: string, run: (screen: Screen) => void): void {
  const screen = new Screen(jsx(app, {}), parse(css), 300, 600, 1);
  frame(screen);
  try { run(screen); } finally { screen.tree.unmount(); ntuiInputModelReset(); }
}
const CSS = "#page{font-size:16px;line-height:20px} ";
const named = (screen: Screen, name: string): number[] => {
  const out: number[] = [];
  for (let n = screen.root + NODE; n < nodeEnd(); n += NODE) if ((mem.readI32(n, N_BITS) & B_ELEMENT) !== 0 && (mem.readI32(styleOf(n), S_FLAGS) & F_NONE) === 0 && kindOfNode(n)?.node.defaultsName === name) out.push(n);
  return out;
};
const markers = (screen: Screen): number[] => named(screen, "li-marker");
const words = (n: number): string => textContent[mem.readI32(n + NODE, N_TEXT)] ?? "";
const said = (screen: Screen): string => markers(screen).map(words).join("").trim();
// Where a box is, in px, from the element that holds it: x, y, width and height.
function around(screen: Screen, n: number): number[] {
  const li = n - mem.readI32(n, N_UP) * NODE, page = screen.root;
  return [pagePosition(page, n, N_X) - pagePosition(page, li, N_X), pagePosition(page, n, N_Y) - pagePosition(page, li, N_Y), mem.readI32(n, N_W), mem.readI32(n, N_H)].map((v) => Math.round(v / PX * 10) / 10);
}
const li = (children: unknown, more: Record<string, unknown> = {}) => jsx("li", { ...more, children });
const list = (tag: "ul" | "ol", items: unknown[], more: Record<string, unknown> = {}) => jsx(tag, { ...more, children: items });

test("a <ul> has a disc before each <li>, a circle inside another list and a square inside two", () => {
  open(() => jsx("div", { id: "page", children: list("ul", [li("um"), li(list("ul", [li(list("ul", [li("tres")]))]))]) }), CSS, (screen) => {
    const found = markers(screen);
    expect(found.length).toBe(4);
    // Chrome: 5px at 16px, 0.33em before the text, in the middle of the line.
    const [x, y, w, h] = around(screen, found[0]!);
    expect([x, y, w, h]).toEqual([-10.2, 8, 5, 5]);
    expect(found.map((n) => mem.readI32(styleOf(n), S_FLAGS) !== 0)).toEqual([true, true, true, true]);
  });
});

test("an <ol> numbers its items, from `start`, backwards with `reversed`, with the letters of `type` and jumping with `value`", () => {
  open(() => jsx("div", { id: "page", children: [
    list("ol", [li("a"), li("b")]),
    list("ol", [li("a"), li("b")], { start: 9 }),
    list("ol", [li("a"), li("b"), li("c")], { reversed: true }),
    list("ol", [li("a"), li("b", { value: 8 }), li("c")]),
    list("ol", [li("a"), li("b", { type: "I" })], { type: "a", start: 4 }),
  ] }), CSS, (screen) => {
    expect(said(screen)).toBe("1. 2. 9. 10. 3. 2. 1. 1. 8. 9. d. V.");
  });
});

test("an item that enters or leaves renumbers the ones after it", () => {
  const items = signal(["a", "b", "c"]);
  open(() => jsx("div", { id: "page", children: jsx("ol", { children: items.get().map((t) => jsx("li", { key: t, value: undefined, children: t })) }) }), CSS, (screen) => {
    expect(said(screen)).toBe("1. 2. 3.");
    items.set(["a", "x", "b", "c"]);
    frame(screen);
    expect(said(screen)).toBe("1. 2. 3. 4.");
    items.set(["x"]);
    frame(screen);
    expect(said(screen)).toBe("1.");
  });
});

test("an item that a class hides is not counted, and typing does not number again", () => {
  const off = signal("");
  open(() => jsx("div", { id: "page", children: jsx("ol", { children: [li("a"), jsx("li", { className: off, children: "b" }), li("c")] }) }), CSS + ".off{display:none}", (screen) => {
    expect(said(screen)).toBe("1. 2. 3.");
    off.set("off");
    frame(screen);
    expect(said(screen)).toBe("1. 2.");
    off.set("");
    frame(screen);
    expect(said(screen)).toBe("1. 2. 3.");
  });
});

test("`list-style: none` on the list and a <li> that is not a list item have no marker", () => {
  open(() => jsx("div", { id: "page", children: [list("ul", [li("um")], { className: "plain" }), list("ul", [li("dois")], { className: "row" })] }), CSS + ".plain{list-style:none} .row li{display:flex}", (screen) => {
    // One list has `none`, and its box is not shown; the items of the other are not list items and have no box.
    expect(markers(screen).length).toBe(0);
  });
});

test("inside, the marker is the first thing in the line, said alone or in the shorthand", () => {
  // The shorthand says the type too: a place alone gives discs, to an <ol> as well.
  for (const said of ["ul,ol{list-style-position:inside;margin:0}", "ul{list-style:inside;margin:0} ol{list-style:decimal inside;margin:0}"]) {
    open(() => jsx("div", { id: "page", children: [list("ul", [li(jsx("span", { id: "word", children: "dentro" }))]), list("ol", [li(jsx("span", { children: "um" }))])] }), CSS + said, (screen) => {
      const [disc, number] = markers(screen);
      expect(around(screen, disc!).slice(0, 1)).toEqual([0]);
      // The word starts 1.34em in, as in Chrome.
      expect(around(screen, disc! + NODE)[0]).toBeCloseTo(23, 0);
      expect(words(number!)).toBe("1. ");
    });
  }
});

test("a `start` read by the component and a `value` in a signal number again", () => {
  const start = signal(1), value = signal(5);
  open(() => jsx("div", { id: "page", children: jsx("ol", { start: start.get(), children: [li("a"), jsx("li", { value, children: "b" }), li("c")] }) }), CSS, (screen) => {
    expect(said(screen)).toBe("1. 5. 6.");
    start.set(3);
    frame(screen);
    expect(said(screen)).toBe("3. 5. 6.");
    value.set(9);
    frame(screen);
    expect(said(screen)).toBe("3. 9. 10.");
  });
});

test("an <li> without a marker takes no node for it, and one that a style shows later is made then", () => {
  const bare = signal(""), Item = (props: { n: number }): UINode => li("item " + props.n);
  const count = (app: () => UINode, css: string): number => {
    let nodes = 0;
    open(app, css, () => { nodes = nodeEnd(); });
    return nodes;
  };
  const rows = (tag: "li" | "div") => () => jsx("div", { id: "page", children: jsx(tag === "li" ? "ul" : "div", { children: Array.from({ length: 100 }, (_, i) => jsx(tag, { children: "x" + i })) }) });
  const css = CSS + "ul{list-style:none;margin:0;padding:0}";
  expect(count(rows("li"), css)).toBe(count(rows("div"), css));
  open(() => jsx("div", { id: "page", children: jsx("ol", { className: bare, children: [li("um"), jsx(Item, { n: 2 })] }) }), CSS + "ol{list-style:none} ol.on{list-style:decimal}", (screen) => {
    expect(markers(screen).length).toBe(0);
    bare.set("on");
    frame(screen);
    frame(screen);
    expect(said(screen)).toBe("1. 2.");
    bare.set("");
    frame(screen);
    expect(markers(screen).length).toBe(0);
  });
  // By a state of the list, which the pointer brings: it settles.
  open(() => jsx("div", { id: "page", children: jsx("ul", { onClick: () => {}, children: [li("um"), jsx(Item, { n: 2 })] }) }), CSS + "ul{list-style:none} ul:hover{list-style:disc}", (screen) => {
    expect(markers(screen).length).toBe(0);
    screen.pointer(POINTER_MOVE, 1, 60, 30, clock, true);
    for (let i = 0; i < 4; i++) frame(screen);
    expect(markers(screen).length).toBe(2);
    const settled = nodeEnd();
    for (let i = 0; i < 4; i++) frame(screen);
    expect([nodeEnd(), screen.tree.late]).toEqual([settled, false]);
  });
});
