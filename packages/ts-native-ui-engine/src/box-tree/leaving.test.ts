import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { ntuiInputModelReset } from "../input/text-editing";
import { nodeEnd } from "./compose";
import { reserveRegion } from "./memory";
import { QUAD } from "./paint";
import { POINTER_DOWN, POINTER_UP, Screen } from "./screen";
import { N_H, N_SPAN, N_TEXT, N_UP, N_W, N_X, N_Y, NODE, S_OPACITY, styleCountOf, styleOf } from "./tables";
import { textContent } from "./text";
import { addressOf } from "./tree";

const quads = reserveRegion(4000 * QUAD);
let clock = 1000;
function frame(screen: Screen, after: number): boolean { clock += after; const drew = screen.frame(clock); if (drew) screen.paint(quads, 4000); return drew; }
function open(app: () => UINode, css: string, run: (screen: Screen) => void): void {
  const screen = new Screen(jsx(app, {}), parse(css), 300, 400, 1);
  frame(screen, 16);
  try { run(screen); } finally { screen.tree.unmount(); ntuiInputModelReset(); }
}
// Every text of the page, in order, and its boxes with how far each parent is.
function words(screen: Screen): string { let out = ""; for (let n = screen.root; n < nodeEnd(); n += NODE) if (mem.readI32(n, N_TEXT) !== 0) out += textContent[mem.readI32(n, N_TEXT)] + " "; return out.trim(); }
function boxes(screen: Screen): number[] { const out: number[] = []; for (let n = screen.root; n < nodeEnd(); n += NODE) for (const at of [N_SPAN, N_UP, N_X, N_Y, N_W, N_H]) out.push(mem.readI32(n, at)); return out; }
function opacity(screen: Screen): number { return mem.readF32(styleOf(addressOf(screen.tree.leaving[0]!.node)), S_OPACITY); }

const CSS = "#page{position:relative;height:400px} .anchor{position:relative;height:40px} .menu{position:absolute;top:40px;left:0;width:100px;height:100px;animation:in 100ms linear}"
  + " .out{animation:out 100ms linear both} @keyframes in{from{opacity:0}to{opacity:1}} @keyframes out{from{opacity:1}to{opacity:0}}";
const menuOf = (children: UINode[]): UINode => jsx("div", { className: "menu", leaveClassName: "out", onClick: () => {}, children });

test("an element with a class for leaving stays until its animation ends, and takes no touch", () => {
  const on = signal(false), below = signal(0);
  const Menu = (): UINode => jsx("div", { className: "anchor", children: [jsx("b", { children: "more" }), on.get() ? menuOf([jsx("b", { children: "edit" }), "x"]) : ""] });
  open(() => jsx("div", { id: "page", onClick: () => below.set(below.get() + 1), children: [jsx(Menu, {}), jsx("p", { children: "after" })] }), CSS, (screen) => {
    const closed = boxes(screen);
    on.set(true);
    frame(screen, 16);
    frame(screen, 200);
    expect(words(screen)).toBe("more edit x after");
    const at = screen.at(50, 90);
    on.set(false);
    frame(screen, 16);
    expect(words(screen)).toBe("more edit x after");
    expect(screen.at(50, 90)).not.toBe(at);
    screen.pointer(POINTER_DOWN, 1, 50, 90, clock, false);
    screen.pointer(POINTER_UP, 1, 50, 90, clock, false);
    expect(below.get()).toBe(1);
    frame(screen, 50);
    expect(opacity(screen)).toBeCloseTo(0.5);
    expect(screen.wake).toBe(0);
    expect(frame(screen, 50)).toBe(true);
    expect(words(screen)).toBe("more after");
    expect(boxes(screen)).toEqual(closed);
    frame(screen, 16);
    expect(screen.wake).toBe(Infinity);
  });
});

test("what is around it can change while it leaves, and an open one takes its place", () => {
  const on = signal(true), turn = signal(0);
  const Menu = (): UINode => jsx("div", { className: "anchor", children: [jsx("b", { children: "more" + turn.get() }), on.get() ? menuOf([jsx("b", { children: "edit" })]) : ""] });
  open(() => jsx("div", { id: "page", children: [jsx("i", { children: "top" + turn.get() }), jsx(Menu, {}), jsx("p", { children: "after" })] }), CSS, (screen) => {
    const opened = boxes(screen);
    on.set(false);
    frame(screen, 16);
    turn.set(1);
    frame(screen, 50);
    expect(words(screen)).toBe("top1 more1 edit after");
    expect(opacity(screen)).toBeCloseTo(0.5);
    on.set(true);
    frame(screen, 16);
    expect(words(screen)).toBe("top1 more1 edit after");
    expect(screen.tree.leaving.length).toBe(0);
    expect(boxes(screen)).toEqual(opened);
    on.set(false);
    frame(screen, 16);
    screen.resize(200, 300, 1);
    frame(screen, 16);
    expect(words(screen)).toBe("top1 more1 after");
  });
});

test("only what is inside moves, and what does not move goes at once", () => {
  const on = signal(true), quiet = signal(true);
  const css = CSS + " .sheet{position:absolute;top:0;left:0} .card{height:50px} .gone .card{animation:out 100ms linear both}";
  open(() => jsx("div", { id: "page", children: [
    on.get() ? jsx("div", { className: "sheet", leaveClassName: "gone", children: [jsx("div", { className: "card", children: "card" })] }) : "",
    quiet.get() ? jsx("div", { className: "sheet", leaveClassName: "none", children: "quiet" }) : "", "end",
  ] }), css, (screen) => {
    quiet.set(false);
    frame(screen, 16);
    expect(words(screen)).toBe("card end");
    on.set(false);
    frame(screen, 16);
    expect(words(screen)).toBe("end card");
    frame(screen, 100);
    expect(words(screen)).toBe("end");
  });
});

test("what is not displayed, or is in what is not, goes at once", () => {
  const on = signal(true);
  const Menu = (): UINode => jsx("div", { className: "anchor", children: on.get() ? menuOf(["x"]) : "" });
  for (const hidden of [".menu{display:none}", ".anchor{display:none}"]) open(() => jsx("div", { id: "page", children: jsx(Menu, {}) }), CSS + hidden, (screen) => {
    on.set(true);
    frame(screen, 16);
    on.set(false);
    frame(screen, 16);
    expect(screen.tree.leaving.length).toBe(0);
  });
});

test("a transition takes it away from how it looked", () => {
  const on = signal(true);
  const css = "#page{position:relative} .m{position:absolute;top:0;left:0;opacity:.8;transition:opacity 100ms linear} .off{opacity:0}";
  open(() => jsx("div", { id: "page", children: on.get() ? jsx("div", { className: "m", leaveClassName: "off", children: "m" }) : "none" }), css, (screen) => {
    on.set(false);
    frame(screen, 16);
    frame(screen, 50);
    expect(opacity(screen)).toBeCloseTo(0.4);
    frame(screen, 50);
    expect(words(screen)).toBe("none");
  });
});

test("an animation that a state starts after a long time without frames starts then", () => {
  open(() => jsx("div", { id: "b", onClick: () => {}, children: "b" }), "#b{width:100px;height:100px} #b:active{animation:in 100ms linear} @keyframes in{from{opacity:0}to{opacity:1}}", (screen) => {
    clock += 10000;
    screen.pointer(POINTER_DOWN, 1, 50, 50, clock, true);
    frame(screen, 100);
    frame(screen, 50);
    expect(mem.readF32(styleOf(addressOf(screen.tree.moving[0]!.node)), S_OPACITY)).toBeCloseTo(0.5);
    screen.pointer(POINTER_UP, 1, 50, 50, clock, true);
  });
});

test("things that come and go a thousand times leave nothing behind", () => {
  const on = signal(false);
  const Menu = (): UINode => jsx("div", { className: "anchor", children: on.get() ? menuOf([jsx("b", { children: "edit" })]) : "" });
  open(() => jsx("div", { id: "page", children: [jsx(Menu, {}), "after"] }), CSS, (screen) => {
    const turn = (gap: number): void => { on.set(true); frame(screen, gap); on.set(false); frame(screen, gap); };
    for (let i = 0; i < 20; i++) turn(i * 13);
    frame(screen, 16);
    frame(screen, 200);
    const styles = styleCountOf(), first = boxes(screen);
    for (let i = 0; i < 1000; i++) turn(i % 130);
    frame(screen, 16);
    frame(screen, 200);
    expect(boxes(screen)).toEqual(first);
    expect(styleCountOf()).toBe(styles);
  });
});

test("another key makes another element: its animation begins again, and the one before it may leave", () => {
  const key = signal(1), other = signal(0);
  const css = CSS + " .b{animation:in 100ms linear}";
  const Badge = (): UINode => jsx("div", { className: "anchor", children: [jsx("b", { className: "b", children: "n" + other.get() }, key.get()), jsx("div", { className: "menu", leaveClassName: "out", children: "m" }, key.get())] });
  open(() => jsx("div", { id: "page", children: jsx(Badge, {}) }), css, (screen) => {
    const shows = (): number => mem.readF32(styleOf(addressOf(screen.tree.places.find((place) => place.element?.className === "b")!.node)), S_OPACITY);
    frame(screen, 50);
    other.set(1);
    frame(screen, 0);
    expect(shows()).toBeCloseTo(0.5);
    expect(screen.tree.leaving.length).toBe(0);
    frame(screen, 100);
    expect(shows()).toBe(1);
    key.set(2);
    frame(screen, 16);
    expect(shows()).toBe(0);
    expect(words(screen)).toBe("n1 m m");
    expect(screen.tree.leaving.length).toBe(1);
    frame(screen, 50);
    expect(shows()).toBeCloseTo(0.5);
    frame(screen, 60);
    expect(words(screen)).toBe("n1 m");
  });
});

test("the boxes that an element makes leave with it, and the class for leaving may change them", () => {
  const on = signal(true), css = CSS + ".menu::before{content:'[';color:red}.menu::after{content:']'}.out::after{content:'>'}.anchor::before{content:'*'}";
  const Menu = (): UINode => jsx("div", { className: "anchor", children: [on.get() ? menuOf(["x"]) : "", "end"] });
  open(() => jsx("div", { id: "page", children: jsx(Menu, {}) }), css, (screen) => {
    frame(screen, 200);
    expect(words(screen)).toBe("* [ x ] end");
    on.set(false);
    frame(screen, 16);
    expect(words(screen)).toBe("* end [ x >");
    frame(screen, 50);
    frame(screen, 200);
    expect(words(screen)).toBe("* end");
    on.set(true);
    frame(screen, 16);
    on.set(false);
    frame(screen, 16);
    on.set(true);
    frame(screen, 16);
    expect(words(screen).replace(" [ x >", "")).toBe("* [ x ] end");
  });
});
