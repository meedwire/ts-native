import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { signal, type UICheckedEvent, type UIElement, type UILayoutEvent, type UINode, type UIPointerEvent } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { FlatList } from "@meedwire/ts-native-ui-react-native";
import { ntuiInputGetValue, ntuiInputModelReset, ntuiInputModelSetValue as ntuiInputSetValue } from "../input/text-editing";
import { reserveRegion } from "./memory";
import { Q_BITS, Q_FILL, Q_SHAPE, QUAD } from "./paint";
import { KEY_BACKSPACE, KEY_ENTER, KEY_TAB, MOD_SHIFT, POINTER_DOWN, POINTER_MOVE, POINTER_UP, Screen } from "./screen";
import { N_H, N_SPAN, N_TEXT, N_W, N_X, N_Y, NODE, PX, S_FILL, S_INK, styleCountOf, styleOf } from "./tables";
import { textContent } from "./text";
import { P_ELEMENT, addressOf, type Place } from "./tree";
import { pagePosition } from "./out-of-flow";
import { scrollRoom } from "./scroll";

const quads = reserveRegion(4000 * QUAD);
let clock = 1000;
function open(app: () => UINode, css: string, run: (screen: Screen) => void, width = 300, height = 400, scale = 1): void {
  const screen = new Screen(jsx(app, {}), parse(css), width, height, scale);
  frame(screen);
  try { run(screen); } finally { screen.setFocus(undefined, false); screen.tree.unmount(); ntuiInputModelReset(); }
}
function frame(screen: Screen, after = 16): boolean { clock += after; const drew = screen.frame(clock); if (drew) screen.paint(quads, 4000); return drew; }
function named(screen: Screen, id: string): Place { return screen.tree.places.find((p) => p.kind === P_ELEMENT && p.element?.id === id)!; }
function center(screen: Screen, id: string): [number, number] {
  const n = addressOf(named(screen, id).node);
  return [(pagePosition(screen.root, n, N_X) + mem.readI32(n, N_W) / 2) / PX, (pagePosition(screen.root, n, N_Y) + mem.readI32(n, N_H) / 2) / PX];
}
function tap(screen: Screen, x: number, y: number): void {
  screen.pointer(POINTER_DOWN, 1, x, y, clock, false);
  clock += 30;
  screen.pointer(POINTER_UP, 1, x, y, clock, false);
  frame(screen);
}
function tapOn(screen: Screen, id: string): void { const [x, y] = center(screen, id); tap(screen, x, y); }
function drag(screen: Screen, x: number, y: number, dx: number, dy: number, steps: number): void {
  screen.pointer(POINTER_DOWN, 1, x, y, clock, false);
  for (let i = 1; i <= steps; i++) { clock += 8; screen.pointer(POINTER_MOVE, 1, x + dx * i / steps, y + dy * i / steps, clock, false); if (i % 2 === 0) frame(screen, 0); }
  screen.pointer(POINTER_UP, 1, x + dx, y + dy, clock, false);
}
const shown = (screen: Screen, id: string): string => textContent[mem.readI32(addressOf(named(screen, id).node + 1), N_TEXT)]!;
const own = (screen: Screen, id: string): string => textContent[mem.readI32(addressOf(named(screen, id).node), N_TEXT)]!;
const fill = (screen: Screen, id: string): number => mem.readI32(styleOf(addressOf(named(screen, id).node)), S_FILL) >>> 0;

test("a touch goes to the nearest handler and to nobody else", () => {
  const said: string[] = [], say = (what: string) => (e: UIPointerEvent) => { said.push(`${what} ${e.type} ${e.currentTarget.id}`); };
  open(() => jsx("div", { id: "out", onClick: say("out"), children: [
    jsx("div", { id: "a", onClick: say("a"), onPress: say("pressed"), children: [jsx("span", { children: "words" })] }),
    jsx("button", { id: "b", disabled: true, onClick: say("b"), children: "no" }),
    jsx("div", { id: "c", onClick: undefined, children: "plain" }),
    jsx("div", { id: "over", onClick: say("over") }),
  ] }), "div{height:40px} #out{height:400px} button{display:block;width:80px;height:40px} #over{position:absolute;left:200px;top:0;width:50px;height:50px;pointer-events:none}", (screen) => {
    tapOn(screen, "a");
    tapOn(screen, "b");
    tap(screen, 10, 100);
    tap(screen, 220, 10);
    expect(said).toEqual(["pressed press a", "out click out", "pressed press a"]);
  });
});

test("what is pressed looks pressed, and not when it scrolls", () => {
  let clicks = 0;
  open(() => jsx("div", { id: "list", children: Array.from({ length: 40 }, (_, i) => jsx("div", { id: "r" + i, className: "row", onClick: () => { clicks += 1; }, children: "row " + i })) }),
    "#list{height:400px;overflow-y:auto} .row{height:50px;background:#ffffff} .row:active{background:#ff0000}", (screen) => {
      screen.pointer(POINTER_DOWN, 1, 20, 70, clock, false);
      frame(screen);
      expect(fill(screen, "r1")).toBe(0xffffffff);
      expect(screen.wake).toBeLessThan(clock + 80);
      frame(screen, 90);
      expect(fill(screen, "r1")).toBe(0xff0000ff);
      screen.pointer(POINTER_MOVE, 1, 20, 40, clock, false);
      frame(screen);
      expect(fill(screen, "r1")).toBe(0xffffffff);
      // The first 8 px only say that it is a scroll.
      expect(named(screen, "list").y).toBe(22 * PX);
      screen.pointer(POINTER_UP, 1, 20, 40, clock + 200, false);
      expect(clicks).toBe(0);
      frame(screen, 216);
      // The scroll bar goes away.
      frame(screen, 1000);
      expect(screen.wake).toBe(Infinity);
      tap(screen, 20, 40);
      expect(clicks).toBe(1);
      expect(fill(screen, "r1")).toBe(0xff0000ff);
      frame(screen, 80);
      expect(fill(screen, "r1")).toBe(0xffffffff);
    });
});

test("a finger that goes on its way touches nothing, even where nothing scrolls", () => {
  let clicks = 0;
  open(() => jsx("div", { id: "page", children: [jsx("div", { id: "a", className: "row", onClick: () => { clicks += 1; } }), jsx("div", { id: "b", className: "row", onClick: () => { clicks += 1; } })] }),
    "#page{height:400px} .row{height:100px;background:#ffffff} .row:active{background:#ff0000}", (screen) => {
      drag(screen, 50, 350, 0, -200, 6);
      drag(screen, 20, 50, 200, 0, 6);
      expect(clicks).toBe(0);
      // It went and came back: a touch no more, and it does not look like one.
      screen.pointer(POINTER_DOWN, 1, 50, 50, clock, false);
      frame(screen, 90);
      expect(fill(screen, "a")).toBe(0xff0000ff);
      clock += 8; screen.pointer(POINTER_MOVE, 1, 50, 62, clock, false);
      frame(screen);
      expect(fill(screen, "a")).toBe(0xffffffff);
      clock += 8; screen.pointer(POINTER_MOVE, 1, 50, 50, clock, false);
      screen.pointer(POINTER_UP, 1, 50, 50, clock, false);
      frame(screen);
      expect(clicks).toBe(0);
      // One that only trembles still is.
      drag(screen, 50, 50, 5, 5, 2);
      expect(clicks).toBe(1);
    });
});

test("what is laid out from the end is scrolled from the end, and back to its beginning", () => {
  const rows = [1, 2, 3, 4, 5].map((n) => jsx("div", { id: "r" + n, className: "row" }));
  const css = (way: string, axis: string): string => `#box{display:flex;box-sizing:border-box;flex-direction:${way};width:200px;height:200px;padding:10px;overflow-${axis}:auto;scrollbar-color:#010101 transparent} .row{flex-shrink:0;width:100px;height:100px}`;
  const barOf = (screen: Screen): number[] => {
    const count = screen.paint(quads, 4000);
    for (let i = 0; i < count; i++) { const q = quads + i * QUAD; if (mem.readI32(q, Q_FILL) >>> 0 === 0xff010101) return [mem.readF32(q, 0), mem.readF32(q, 4), mem.readF32(q, 8), mem.readF32(q, 12)]; }
    return [];
  };
  open(() => jsx("div", { id: "box", children: rows }), css("column-reverse", "y"), (screen) => {
    const box = named(screen, "box");
    // At the end, where it opens, there is nothing further.
    screen.wheel(50, 50, 0, 100);
    frame(screen);
    expect(box.y).toBe(0);
    screen.wheel(50, 50, 0, -100);
    frame(screen);
    expect(box.y / PX).toBe(-100);
    // 520 px of contents and padding in 200: a third of the way is 100 of 320.
    const [, top, , long] = barOf(screen);
    expect(Math.round((top! - 2) / (196 - long!) * 320)).toBe(220);
    screen.wheel(50, 50, 0, -1000);
    frame(screen);
    expect(box.y / PX).toBe(-320);
    // The finger brings the end back, and a throw comes to rest there.
    drag(screen, 50, 150, 0, -100, 5);
    for (let i = 0; i < 200; i++) frame(screen);
    expect(box.y).toBeGreaterThan(-320 * PX);
    expect(box.y).toBeLessThanOrEqual(0);
  });
  open(() => jsx("div", { id: "box", children: rows }), css("row-reverse", "x"), (screen) => {
    screen.wheel(50, 50, -1000, 0);
    frame(screen);
    expect(named(screen, "box").x / PX).toBe(-320);
  });
});

test("a box with overscroll-behavior does not hand the scroll it cannot use to what is around it", () => {
  // As measured in Chrome 159: it also holds it with nothing to scroll and with `overflow: hidden`, and not with `clip` or `visible`.
  const around = (inner: string, dx: number, dy: number, content = "width:500px;height:500px"): number[] => {
    let moved: number[] = [];
    open(() => jsx("div", { id: "outer", children: [jsx("div", { id: "inner", children: [jsx("div", { id: "tall" })] }), jsx("div", { id: "after" })] }),
      `#outer{width:200px;height:200px;overflow:auto} #inner{width:150px;height:100px;overflow:auto;${inner}} #tall{${content}} #after{width:500px;height:500px}`, (screen) => {
        // The first wheel takes the box to its end.
        for (let i = 0; i < 2; i++) { screen.wheel(50, 50, dx, dy); frame(screen); }
        const outer = named(screen, "outer");
        moved = [outer.x / PX, outer.y / PX];
      });
    return moved;
  };
  expect(around("", 0, 1000)).toEqual([0, 400]);
  for (const kept of ["contain", "none", "auto contain"]) expect([kept, around(`overscroll-behavior:${kept}`, 0, 1000)]).toEqual([kept, [0, 0]]);
  expect(around("overscroll-behavior-y:contain", 0, 1000)).toEqual([0, 0]);
  expect(around("--kept:contain;overscroll-behavior:var(--kept)", 0, 1000)).toEqual([0, 0]);
  expect(around("overscroll-behavior:contain", 0, 1000, "height:20px")).toEqual([0, 0]);
  expect(around("overflow:hidden;overscroll-behavior:contain", 0, 1000)).toEqual([0, 0]);
  for (const free of ["clip", "visible"]) expect([free, around(`overflow:${free};overscroll-behavior:contain`, 0, 1000)]).toEqual([free, [0, 400]]);
  expect(around("overscroll-behavior:contain;overscroll-behavior-y:auto", 0, 1000)).toEqual([0, 400]);
  // Each axis on its own.
  expect(around("overscroll-behavior-x:contain", 0, 1000)).toEqual([0, 400]);
  expect(around("overscroll-behavior-x:contain", 1000, 0)).toEqual([0, 0]);
  expect(around("overscroll-behavior:auto contain", 1000, 0)).toEqual([300, 0]);
});

test("a box that hides what goes past keeps the scroll from when a class says so", () => {
  const kept = signal("");
  open(() => jsx("div", { id: "outer", children: [jsx("div", { id: "inner", className: kept.get(), children: [jsx("div", { id: "tall" })] }), jsx("div", { id: "after" })] }),
    "#outer{width:200px;height:200px;overflow:auto} #inner{width:150px;height:100px;overflow:hidden} #inner.kept{overscroll-behavior:contain} #tall{height:500px} #after{height:500px}", (screen) => {
      const at = (): number => { screen.wheel(50, 50, 0, 10); frame(screen); return named(screen, "outer").y / PX; };
      kept.set("kept");
      frame(screen);
      expect(at()).toBe(0);
      kept.set("");
      frame(screen);
      expect(at()).toBe(10);
    });
});

test("overscroll-behavior holds a finger too, the boxes inside still hand over to it, and it keeps the page where it is", () => {
  const page = (kept: string): void => {
    open(() => jsx("main", { children: [jsx("div", { id: "keeps", children: [jsx("div", { id: "inner", children: [jsx("div", { id: "tall" })] }), jsx("div", { id: "after" })] }), jsx("div", { id: "rest" })] }),
      `#keeps{height:200px;overflow:auto;${kept}} #inner{height:100px;overflow:auto} #tall{height:300px} #after{height:300px} #rest{height:600px}`, (screen) => {
        const keeps = named(screen, "keeps"), inner = named(screen, "inner"), all = screen.tree.places[0]!;
        const fling = (): void => { drag(screen, 50, 90, 0, -80, 5); for (let i = 0; i < 200; i++) frame(screen); };
        for (let i = 0; i < 2; i++) { screen.wheel(50, 50, 0, 1000); frame(screen); }
        // The box inside is at its end: the one that keeps got the second wheel.
        expect([inner.y / PX, keeps.y / PX, all.y / PX]).toEqual([200, 200, 0]);
        screen.wheel(50, 150, 0, 100);
        frame(screen);
        const wheeled = all.y / PX;
        expect(wheeled).toBe(kept === "" ? 100 : 0);
        fling();
        expect(all.y / PX > wheeled).toBe(kept === "");
      });
  };
  page("overscroll-behavior:contain");
  page("");
});

test("the scroll bar nobody styled is thin and round, off the edge, has no track, and is seen over light and dark", () => {
  open(() => jsx("div", { id: "both", children: [jsx("div", { id: "large" })] }), "#both{width:200px;height:400px;overflow:auto} #large{width:400px;height:2000px}", (screen) => {
    screen.wheel(50, 50, 0, 400);
    frame(screen);
    const count = screen.paint(quads, 4000), bars: number[][] = [];
    for (let i = 0; i < count; i++) {
      const q = quads + i * QUAD;
      if (mem.readI32(q, Q_FILL) >>> 0 === 0xa0808080) bars.push([mem.readF32(q, 0), mem.readF32(q, 4), mem.readF32(q, 8), mem.readF32(q, 12), mem.readU16(q, Q_SHAPE) / 16]);
    }
    // Neither reaches the corner where the two would cross. Of the 392 left to the first a fifth is the bar, and a quarter of the rest went by.
    expect(bars).toEqual([[194, 80, 4, 79, 2], [2, 394, 96, 4, 2]]);
  });
});

test("a scroll bar goes over all that is inside its box, and under what is over the box", () => {
  const one = (name: string, inside?: UIElement): UIElement => jsx("div", { className: name, children: inside });
  open(() => jsx("div", { children: [
    jsx("div", { id: "list", children: [one("flow"), one("placed", one("nested")), one("high"), one("faded", one("deep"))] }),
    one("menu"),
  ] }), `#list{position:relative;width:200px;height:400px;overflow-y:auto;scrollbar-color:#010101 transparent}
    #list div{height:300px} .flow{background:#020202} .placed{position:relative;background:#030303} .nested{position:relative;z-index:1;background:#040404}
    .high{position:relative;z-index:5;background:#050505} .faded{opacity:0.99;background:#060606} .deep{position:relative;background:#070707}
    .menu{position:absolute;z-index:9;top:0;left:0;width:300px;height:300px;background:#080808}`, (screen) => {
    screen.wheel(50, 350, 0, 100);
    frame(screen);
    const count = screen.paint(quads, 4000), order: number[] = [];
    for (let i = 0; i < count; i++) { const blue = mem.readI32(quads, i * QUAD + Q_FILL) & 255; if (blue > 0 && blue < 9) order.push(blue); }
    expect(order).toEqual([2, 3, 4, 1, 8]);
    screen.wheel(50, 350, 0, 600);
    frame(screen);
    const all = screen.paint(quads, 4000), last: number[] = [];
    for (let i = 0; i < all; i++) { const blue = mem.readI32(quads, i * QUAD + Q_FILL) & 255; if (blue > 0 && blue < 9) last.push(blue); }
    expect(last).toEqual([6, 7, 5, 1, 8]);
  });
});

test("scroll bars show while something moves, go away by themselves, and ask for nothing after that", () => {
  const list = signal(0);
  open(() => jsx("div", { id: "list", children: [jsx("div", { id: "long", children: "n " + list.value })] }),
    "#list{height:400px;overflow-y:auto;scrollbar-color:#ff0000 transparent} #long{height:2000px}", (screen) => {
      const bar = (): number => {
        const count = screen.paint(quads, 4000);
        for (let i = 0; i < count; i++) { const fill = mem.readI32(quads, i * QUAD + Q_FILL) >>> 0; if ((fill & 0xffffff) === 0x0000ff) return fill >>> 24; }
        return 0;
      };
      expect(bar()).toBe(0);
      screen.wheel(50, 50, 0, 300);
      frame(screen);
      expect(bar()).toBe(255);
      // Another turn of the component, and the bar goes on.
      list.value = 1;
      frame(screen, 500);
      expect(bar()).toBe(255);
      expect(screen.wake).toBeLessThanOrEqual(clock + 100);
      frame(screen, 250);
      expect(bar()).toBeGreaterThan(100);
      expect(bar()).toBeLessThan(200);
      frame(screen, 200);
      expect(bar()).toBe(0);
      expect(screen.wake).toBe(Infinity);
      expect(frame(screen)).toBe(false);
      // A finger that is held still keeps it.
      screen.pointer(POINTER_DOWN, 1, 50, 200, clock, false);
      clock += 8; screen.pointer(POINTER_MOVE, 1, 50, 150, clock, false);
      frame(screen); frame(screen, 5000);
      expect(bar()).toBe(255);
      expect(screen.wake).toBe(Infinity);
      screen.pointer(POINTER_UP, 1, 50, 150, clock, false);
      frame(screen); frame(screen, 1000);
      expect(bar()).toBe(0);
    });
});

test("a scroll that snaps comes to rest where its contents ask", () => {
  open(() => jsx("div", { id: "strip", children: Array.from({ length: 10 }, (_, i) => jsx("div", { className: "card", children: String(i) })) }),
    "#strip{display:flex;width:300px;height:100px;overflow-x:auto;scroll-snap-type:x mandatory;scroll-padding-left:20px} .card{flex:none;width:200px;height:80px;scroll-snap-align:start}", (screen) => {
      const strip = named(screen, "strip"), rest = (): number => { for (let i = 0; i < 200; i++) frame(screen); return strip.x / PX; };
      expect(rest()).toBe(0);
      // Let go slowly: the closest one. Thrown: the one closest to where it would have stopped.
      for (const [way, steps] of [[-130, 60], [130, 60], [-150, 12], [150, 12]] as const) {
        drag(screen, 150, 50, way, 0, steps);
        const at = rest();
        expect(at === 0 || (at + 20) % 200 === 0).toBe(true);
      }
      drag(screen, 150, 50, -130, 0, 20);
      frame(screen);
      // A touch in the middle of a throw stops it, and it goes on to rest afterwards.
      tap(screen, 100, 50);
      expect((rest() + 20) % 200).toBe(0);
      screen.wheel(100, 50, 70, 0);
      const moved = strip.x / PX;
      expect((moved + 20) % 200).toBe(70);
      expect((rest() + 20) % 200).toBe(0);
    });
});

test("a box that wants to know its size is told before it is drawn, and again only when it changed", () => {
  const heard: string[] = [], tall = signal(30), dock = signal(0), other = signal(0);
  const hear = (e: UILayoutEvent): void => { heard.push([e.type, e.currentTarget.id, e.x, e.y, e.width, e.height].join(" ")); dock.set(e.height); };
  open(() => jsx("div", { className: "page", children: [
    jsx("div", { id: "list", onPress: () => {}, children: jsx(() => jsx("div", { id: "end", style: { height: "10px", marginBottom: dock.get() + "px" } }), {}) }),
    jsx(() => jsx("div", { id: "bar", onLayout: hear, style: { height: tall.get() + "px" }, children: "n" + other.get() }), {}),
  ] }), ".page{position:relative;box-sizing:border-box;height:400px;padding:7px} #list{display:flow-root} #bar{position:absolute;left:10px;right:20px;bottom:0}", (screen) => {
    const below = (): number => mem.readI32(addressOf(named(screen, "list").node), N_H) / PX;
    expect(heard).toEqual(["layout bar 10 370 270 30"]);
    expect(below()).toBe(40);
    frame(screen);
    // Composed again, with the same size.
    other.set(1);
    frame(screen);
    expect(heard.length).toBe(1);
    tall.set(50);
    frame(screen);
    expect(heard.slice(1)).toEqual(["layout bar 10 350 270 50"]);
    expect(below()).toBe(60);
    screen.resize(200, 400, 1);
    frame(screen);
    expect(heard.slice(2)).toEqual(["layout bar 10 350 170 50"]);
  });
});

test("a throw goes on, stops at the end, and a touch only stops it", () => {
  let clicks = 0;
  const heard: number[] = [];
  open(() => jsx("div", { id: "list", onScroll: (e: { scrollY: number }) => { heard.push(e.scrollY); }, children: Array.from({ length: 200 }, (_, i) => jsx("div", { className: "row", onClick: () => { clicks += 1; }, children: "row " + i })) }),
    "#list{height:400px;overflow-y:auto} .row{height:50px}", (screen) => {
      const list = named(screen, "list");
      drag(screen, 20, 380, 0, -300, 20);
      const left = list.y;
      expect(Math.abs(left / PX - 292)).toBeLessThan(1);
      const steps: number[] = [];
      for (let i = 0; i < 10; i++) { const was = list.y; frame(screen); steps.push(list.y - was); }
      expect(steps.every((v, i) => v > 0 && (i === 0 || v <= steps[i - 1]!))).toBe(true);
      tap(screen, 20, 100);
      const there = list.y;
      frame(screen, 100);
      expect(list.y).toBe(there);
      expect(clicks).toBe(0);
      expect(heard[heard.length - 1]).toBe(there / PX);
      for (let i = 0; i < 12; i++) { drag(screen, 20, 380, 0, -360, 6); for (let j = 0; j < 400 && screen.wake === 0; j++) frame(screen); }
      expect(list.y).toBe((200 * 50 - 400) * PX);
      frame(screen, 1000);
      expect(screen.wake).toBe(Infinity);
      expect(frame(screen)).toBe(false);
      screen.wheel(20, 20, 0, -120);
      expect(list.y).toBe((200 * 50 - 520) * PX);
    });
});

test("the axis of a drag is the one it starts on, and a box at its end leaves it to the one around", () => {
  open(() => jsx("div", { id: "wide", children: jsx("div", { id: "tall", children: jsx("div", { id: "in" }) }) }), "#wide{width:300px;height:400px;overflow-x:auto} #tall{width:900px;height:400px;overflow-y:auto} #in{height:2000px}", (screen) => {
    drag(screen, 200, 200, -100, 30, 10);
    screen.pointer(POINTER_DOWN, 1, 200, 200, clock, false);
    screen.pointer(POINTER_UP, 1, 200, 200, clock, false);
    expect(named(screen, "wide").x).toBeGreaterThan(80 * PX);
    expect(named(screen, "tall").y).toBe(0);
    drag(screen, 200, 200, 20, -100, 10);
    expect(named(screen, "tall").y).toBeGreaterThan(80 * PX);
  });
});

test("rows appear on the way", () => {
  open(() => FlatList<number>({ nativeID: "rows", data: Array.from({ length: 500 }, (_, i) => i), keyExtractor: (i: number) => "" + i, estimatedItemSize: 40, renderItem: ({ item }: { item: number }) => jsx("div", { id: "row" + item, className: "row", children: "row " + item }) }),
    ".ntui-rn-scroll-y{overflow-y:auto;height:400px} .row{height:52px}", (screen) => {
      for (let i = 0; i < 6; i++) { drag(screen, 20, 380, 0, -360, 6); for (let j = 0; j < 400 && screen.wake === 0; j++) frame(screen); }
      const list = screen.tree.scrolled[0]!, first = Math.floor(list.y / PX / 52);
      expect(first).toBeGreaterThan(40);
      expect(textContent.includes("row " + (first + 3))).toBe(true);
    });
});

test("fields: typing, the hint, the caret, what the app is told", () => {
  const name = signal(""), said: string[] = [], hear = (e: UIPointerEvent) => { said.push(e.type + " " + (e.value ?? "")); };
  open(() => jsx("div", { children: [
    jsx("input", { id: "free", placeholder: "Name", onFocus: hear, onBlur: hear, onInput: hear, onChange: hear, onSubmit: hear, maxLength: 5 }),
    jsx("input", { id: "app", value: name, onInput: (e: UIPointerEvent) => { name.set((e.value ?? "").toUpperCase()); } }),
    jsx("input", { id: "secret", type: "password" }),
    jsx("label", { id: "for", htmlFor: "free", children: "Name" }),
    jsx("input", { id: "fixed", value: "as is", readOnly: true }),
  ] }), "input{display:block;height:30px;width:80px;padding:0;border:0;background:#ffffff} input:focus{background:#00ff00} label{display:block;height:30px} :placeholder-shown{background:#0000ff}", (screen) => {
    expect(shown(screen, "free")).toBe("Name");
    expect(fill(screen, "free")).toBe(0xffff0000);
    tapOn(screen, "free");
    expect(screen.typing).toBe(true);
    for (const letter of "abcdefg") screen.insert(letter);
    expect(shown(screen, "free")).toBe("abcde");
    expect(fill(screen, "free")).toBe(0xff00ff00);
    screen.key(KEY_BACKSPACE, 0);
    screen.key(KEY_ENTER, 0);
    screen.compose("é");
    expect(shown(screen, "free")).toBe("abcdé");
    tapOn(screen, "app");
    expect(said).toEqual(["focus ", "input a", "input ab", "input abc", "input abcd", "input abcde", "input abcd", "change abcd", "submit abcd", "input abcdé", "change abcdé", "blur "]);
    screen.insert("ana");
    expect([name.get(), shown(screen, "app")]).toEqual(["ANA", "ANA"]);
    screen.insert("b");
    expect(shown(screen, "app")).toBe("ANAB");
    name.set("");
    frame(screen);
    expect(shown(screen, "app")).toBe(" ");
    screen.key(KEY_TAB, 0);
    screen.insert("abc");
    expect(shown(screen, "secret")).toBe("•••");
    expect(screen.copy(false)).toBe("");
    screen.key(KEY_TAB, MOD_SHIFT);
    screen.key(KEY_TAB, MOD_SHIFT);
    expect(screen.focus === named(screen, "free")).toBe(true);
    expect(screen.copy(true)).toBe("abcdé");
    expect(shown(screen, "free")).toBe("Name");
    tapOn(screen, "fixed");
    screen.insert("x");
    screen.key(KEY_BACKSPACE, 0);
    expect(shown(screen, "fixed")).toBe("as is");
    expect(screen.typing).toBe(false);
    tapOn(screen, "for");
    expect(screen.focus === named(screen, "free")).toBe(true);
    tap(screen, 200, 390);
    expect(screen.focus).toBeUndefined();
    expect(frame(screen, 5000)).toBe(false);
  });
});

test("a finger anywhere outside of a field takes the focus from it, also over what listens to nothing", () => {
  const said: string[] = [];
  open(() => jsx("div", { id: "page", children: [
    jsx("input", { id: "f", onFocus: () => said.push("focus"), onBlur: () => said.push("blur"), onChange: (e: { value: string }) => said.push("change " + e.value) }), jsx("p", { children: "words" }),
  ] }), "#page{height:400px} #f{display:block;width:200px;height:40px} p{height:40px;margin:0}", (screen) => {
    // Over the words and over the empty part of the page: neither has a place.
    for (const y of [60, 300]) {
      said.length = 0;
      tapOn(screen, "f");
      screen.insert("a");
      expect(screen.typing).toBe(true);
      // A finger that scrolls or strays leaves it.
      drag(screen, 20, y, 0, 30, 4);
      expect(screen.typing).toBe(true);
      tap(screen, 20, y);
      expect([screen.focus?.element?.id, screen.typing, said.map((one) => one.split(" ")[0])]).toEqual([undefined, false, ["focus", "change", "blur"]]);
    }
  });
});

test("the app reads and writes a field by its id, touched or not", () => {
  const heard: string[] = [], there = signal(true), hear = (): void => { heard.push(ntuiInputGetValue("#mail") + "/" + ntuiInputGetValue("#pass")); };
  open(() => jsx("div", { children: [
    jsx("input", { id: "mail", placeholder: "Mail", onInput: hear }),
    jsx(() => there.get() ? jsx("input", { id: "pass", type: "password", onInput: hear }) : jsx("div", { children: "none" }), {}),
  ] }), "input{display:block;height:30px;width:80px;padding:0;border:0}", (screen) => {
    tapOn(screen, "mail");
    screen.insert("a");
    tapOn(screen, "pass");
    screen.insert("b");
    expect(heard).toEqual(["a/", "a/b"]);
    ntuiInputSetValue("#mail", "");
    frame(screen);
    expect(shown(screen, "mail")).toBe("Mail");
    there.set(false);
    frame(screen);
    expect(ntuiInputGetValue("#pass")).toBe("");
    ntuiInputSetValue("#pass", "xyz");
    there.set(true);
    frame(screen);
    expect(shown(screen, "pass")).toBe("•••");
    ntuiInputSetValue("#pass", "");
    frame(screen);
    tapOn(screen, "pass");
    screen.insert("c");
    expect(heard).toEqual(["a/", "a/b", "/c"]);
  });
});

test("a long value scrolls inside its field, and a touch puts the caret at a letter", () => {
  open(() => jsx("input", { id: "f", value: "" }), "input{display:block;height:30px;width:80px;padding:0;border:0;background:#ffffff}", (screen) => {
    tapOn(screen, "f");
    screen.insert("mmmmmmmmmmmmmmmm");
    frame(screen);
    const field = named(screen, "f"), last = (): number => { const count = screen.paint(quads, 4000); for (let i = count - 1; i >= 0; i--) if ((mem.readI32(quads, i * QUAD + Q_BITS) & 15) === 0 && mem.readI32(quads, i * QUAD + Q_FILL) !== -1) return mem.readF32(quads, i * QUAD); return -1; };
    expect(field.x).toBeGreaterThan(100 * PX);
    expect(last()).toBe(79);
    clock += 1000;
    tap(screen, 40, 15);
    expect(Math.abs(last() - 40)).toBeLessThan(8);
    screen.insert("|");
    const text = shown(screen, "f");
    expect(text.indexOf("|")).toBeGreaterThan(5);
    expect(text.indexOf("|")).toBeLessThan(16);
    frame(screen, 1);
    expect(frame(screen, 600)).toBe(false);
    expect(frame(screen, 600)).toBe(true);
    screen.setFocus(undefined, false);
    expect(field.x).toBe(0);
  });
});

test("boxes, dots and labels", () => {
  const heard: string[] = [], hear = (e: UICheckedEvent) => { heard.push(`${e.type} ${e.target.id} ${e.target.checked}`); }, on = signal(false);
  open(() => jsx("div", { children: [
    jsx("label", { id: "l", children: ["Yes ", jsx("input", { id: "box", type: "checkbox", onChange: hear })] }),
    jsx("input", { id: "d1", type: "radio", name: "n", defaultChecked: true, onChange: hear }), jsx("input", { id: "d2", type: "radio", name: "n", onChange: hear }),
    jsx(() => jsx("input", { id: "app", type: "checkbox", checked: on.get(), onChange: (e: UICheckedEvent) => { hear(e); if (heard.length > 4) on.set(e.target.checked); } }), {}),
  ] }), "label{display:block;height:40px} input{margin:10px}", (screen) => {
    const checked = (id: string): boolean => ((named(screen, id).inside.node.stateBits ?? 0) & 128) !== 0;
    tap(screen, 5, 20);
    tapOn(screen, "d2");
    tapOn(screen, "d2");
    expect([checked("box"), checked("d1"), checked("d2")]).toEqual([true, false, true]);
    screen.setFocus(named(screen, "box"), false);
    screen.insert(" ");
    expect(checked("box")).toBe(false);
    tapOn(screen, "app");
    expect(checked("app")).toBe(false);
    tapOn(screen, "app");
    expect(checked("app")).toBe(true);
    expect(heard).toEqual(["change box true", "change d2 true", "change box false", "change app true", "change app true"]);
  });
});

test("another size keeps what was done", () => {
  open(() => jsx("div", { id: "s", children: [jsx("input", { id: "f" }), jsx("div", { id: "in", children: "text" })] }), "#s{height:100px;overflow-y:auto} #in{height:900px} input{display:block;height:30px} @media (min-width:500px){#in{height:700px}}", (screen) => {
    tapOn(screen, "f");
    screen.insert("kept");
    drag(screen, 20, 80, 0, -58, 10);
    const y = named(screen, "s").y;
    screen.resize(600, 400, 1);
    expect(mem.readI32(addressOf(named(screen, "s").node), N_W)).toBe(600 * PX);
    screen.stop();
    frame(screen);
    expect([named(screen, "s").y, shown(screen, "f")]).toEqual([y, "kept"]);
    expect(screen.focus === named(screen, "f")).toBe(true);
    screen.insert("!");
    expect(shown(screen, "f")).toBe("kept!");
  });
});

test("the keyboard of the host covers the page and the field stays in sight", () => {
  open(() => jsx("div", { children: [jsx("div", { id: "gap" }), jsx("input", { id: "low", type: "text", placeholder: "type" })] }), "#gap{height:340px} input{display:block;height:30px;width:200px}", (screen) => {
    expect(screen.typing).toBe(false);
    tapOn(screen, "low");
    expect(screen.typing).toBe(true);
    screen.commit();
    screen.cover(200);
    frame(screen);
    screen.compose("ab");
    frame(screen);
    screen.commit();
    screen.cover(0);
    frame(screen);
    expect(shown(screen, "low")).toBe("ab");
  });
});

test("a page of another size keeps the field, its text and the caret", () => {
  open(() => jsx("div", { children: [jsx("div", { id: "gap" }), jsx("input", { id: "low", type: "text", placeholder: "type" })] }), "#gap{height:40px} input{display:block;height:30px;width:200px}", (screen) => {
    tapOn(screen, "low");
    screen.insert("ab");
    screen.resize(300, 350, 1);
    frame(screen);
    expect(screen.typing).toBe(true);
    screen.insert("c");
    frame(screen);
    expect(shown(screen, "low")).toBe("abc");
  });
});

test("a touch reaches what a transform moved, where it is seen", () => {
  const menu = signal(false), said: string[] = [];
  const app = () => jsx("div", { id: "page", className: menu.get() ? "open" : "", children: [
    jsx("div", { id: "drawer", children: [jsx("div", { id: "one", onPress: () => said.push("one") }), jsx("div", { id: "two", onPress: () => said.push("two") })] }),
    jsx("div", { id: "scrim", onPress: () => said.push("scrim") }),
  ] });
  open(app, "#page{position:relative;width:300px;height:400px;overflow:hidden} #drawer{position:absolute;top:0;left:0;width:200px;height:400px;z-index:2;overflow:hidden;transform:translateX(-200px)} .open #drawer{transform:translateX(0px)}"
    + " #one,#two{height:50px} #scrim{position:absolute;top:0;left:0;right:0;bottom:0}", (screen) => {
    tap(screen, 20, 20);
    menu.set(true);
    frame(screen);
    tap(screen, 20, 20);
    tap(screen, 199.7, 70.3);
    tap(screen, 200.5, 20);
    expect(said).toEqual(["scrim", "one", "two", "scrim"]);
  });
});

test("moved, scaled, turned and nested boxes are touched as if they were placed there", () => {
  const app = () => jsx("div", { id: "page", children: ["a", "b", "c", "d", "e"].map((id) => jsx("div", { id, className: "box", children: jsx("div", { id: `${id}1`, children: jsx("div", { id: `${id}2` }) }) })) });
  const inner = "#page{position:relative;height:400px} .box{position:absolute;width:80px;height:60px} .box div{height:30px;width:40px} .box div div{height:10px;width:10px}";
  const at = "#a{left:20px;top:30px} #b{left:120px;top:30px;width:160px;height:120px} #b1{width:80px;height:60px} #b2{width:20px;height:20px} #c{left:50px;top:200px} #c1{margin-left:-30px} #d{left:150px;top:200px} #d1{margin-left:7px;overflow:hidden} #e{left:20px;top:300px;overflow:hidden} #e1{margin-left:60px}";
  const moved = "#a{transform:translate(20px,30px)} #b{left:120px;top:30px;transform:scale(2);transform-origin:0 0} #c{left:0;top:200px;transform:translateX(50px)} #c1{transform:translateX(-30px)}"
    + " #d{left:140px;top:190px;transform:translate(10px,10px);overflow:hidden} #d1{transform:translateX(7px);overflow:hidden} #e{left:20px;top:300px;overflow:hidden} #e1{transform:translateX(60px)}";
  // Counted from the page, as the boxes come in the same order.
  const hits = (css: string): number[] => {
    const out: number[] = [];
    // The middle of each step, as the sides fall between two pixels when they are moved.
    open(app, inner + css, (screen) => { for (let y = 0.5; y < 400; y += 5) for (let x = 0.5; x < 300; x += 5) out.push(screen.at(x, y) - screen.at(299, 1)); });
    return out;
  };
  const want = hits(at), got = hits(moved);
  expect(new Set(want).size).toBe(16);
  expect(got.flatMap((node, i) => node === want[i] ? [] : [`${i % 60 * 5},${Math.floor(i / 60) * 5} ${node} ${want[i]}`])).toEqual([]);
});

test("a box checked by a signal follows it, and so does what is beside it", () => {
  const on = signal(false);
  open(() => jsx("div", { children: [
    jsx("input", { id: "box", type: "checkbox", checked: on, onChange: (e: UICheckedEvent) => on.set(e.target.checked) }), jsx("span", { id: "words", onClick: () => {}, children: "words" }),
  ] }), "#words{color:#ff0000}#box:checked + #words{color:#0000ff}", (screen) => {
    const ink = (): number => mem.readI32(styleOf(addressOf(named(screen, "words").node)), S_INK) >>> 0, before = ink();
    tapOn(screen, "box");
    expect(on.get()).toBe(true);
    const after = ink();
    expect(after).not.toBe(before);
    on.set(false);
    frame(screen);
    expect(ink()).toBe(before);
    tapOn(screen, "box");
    expect(ink()).toBe(after);
  });
});

function boxes(screen: Screen): number[] {
  const out: number[] = [];
  for (let i = 0; i < mem.readI32(screen.root, N_SPAN); i++) for (const at of [N_X, N_Y, N_W, N_H]) out.push(mem.readI32(screen.root + i * NODE, at));
  return out;
}
const TURNS = "#page{padding:4%;width:90%;max-width:min(80%,900px)}.k{margin:calc(2% + 3px);width:50%}@keyframes in{from{opacity:0;transform:scale(.5)}to{opacity:1;transform:scale(1)}}.in{animation:in 50ms both;height:10px}#list{height:200px;overflow-y:auto}";
test("a screen that turns again and again keeps no styles of the sizes it had", () => {
  const rows = Array.from({ length: 200 }, (_, i) => i);
  open(() => jsx("div", { id: "page", children: [jsx("div", { className: "k", children: "one" }), jsx("div", { className: "in" }),
    FlatList<number>({ nativeID: "list", data: rows, keyExtractor: (i: number) => "" + i, estimatedItemSize: 20, renderItem: ({ item }: { item: number }) => jsx("div", { className: "k", children: "row " + item }) })] }), TURNS, (screen) => {
    const turn = (): void => { screen.resize(400, 300, 1); frame(screen); frame(screen); screen.resize(300, 400, 1); frame(screen); frame(screen); };
    turn();
    const first = boxes(screen), styles = styleCountOf();
    for (let i = 0; i < 1200; i++) turn();
    expect(styleCountOf()).toBe(styles);
    expect(boxes(screen)).toEqual(first);
  });
});

test("animated things that come and go for a long time leave the page as it was", () => {
  const on = signal(0);
  open(() => jsx("div", { id: "page", children: [jsx("div", { className: "k", children: "one" }), on.get() % 2 === 0 ? jsx("div", { className: "in" }) : jsx("p", { children: "none" })] }), TURNS, (screen) => {
    const first = boxes(screen);
    for (let i = 1; i <= 40000; i++) { on.set(i); frame(screen); }
    expect(styleCountOf()).toBeLessThan(16000);
    expect(boxes(screen)).toEqual(first);
  });
}, 60000);

test("what is beside a checked box stays so when the component around them runs again", () => {
  const turn = signal(0);
  open(() => jsx("div", { children: [
    jsx("b", { id: "turn", onClick: () => {}, children: "" + turn.get() }), jsx("input", { id: "box", type: "checkbox" }), jsx("span", { id: "words", onClick: () => {}, children: "words" }),
  ] }), "#words{color:#ff0000}#box:checked + #words{color:#0000ff}", (screen) => {
    const ink = (): number => mem.readI32(styleOf(addressOf(named(screen, "words").node)), S_INK) >>> 0;
    tapOn(screen, "box");
    const after = ink();
    turn.set(1);
    frame(screen);
    expect(ink()).toBe(after);
    screen.resize(200, 300, 1);
    frame(screen);
    expect(ink()).toBe(after);
    tapOn(screen, "box");
    expect(ink()).not.toBe(after);
  });
});

test("an element without children shows its value, and follows it", () => {
  const word = signal("one"), count = signal(1);
  open(() => jsx("div", { children: [jsx("button", { id: "b", value: "n " + count.get(), onPress: () => {} }), jsx("span", { id: "s", value: word, onClick: () => {} }), jsx("div", { id: "d", value: word, onClick: () => {} })] }), "", (screen) => {
    expect([own(screen, "b"), own(screen, "s"), own(screen, "d")]).toEqual(["n 1", "one", "one"]);
    word.set("other");
    count.set(2);
    frame(screen);
    expect([own(screen, "b"), own(screen, "s"), own(screen, "d")]).toEqual(["n 2", "other", "other"]);
  });
});

test("translate, rotate and scale move on their own, in a transition and in an animation", () => {
  const css = "#page{position:relative;height:400px} .box{position:absolute;left:0;width:20px;height:20px}"
    + " #a{top:0;transition:translate 100ms linear} #a.on{translate:200px 0} #b{top:100px;animation:go 100ms linear both} @keyframes go{from{translate:0 0}to{translate:200px 0;scale:2}}";
  const on = signal(false);
  open(() => jsx("div", { id: "page", children: [
    jsx("div", { id: "a", className: on.get() ? "box on" : "box", onClick: () => {} }), jsx("div", { id: "b", className: "box", onClick: () => {} }),
  ] }), css, (screen) => {
    const page = screen.at(299, 399), over = (x: number, y: number): boolean => screen.at(x, y) !== page;
    expect([over(10, 10), over(110, 10)]).toEqual([true, false]);
    on.set(true);
    frame(screen, 0);
    frame(screen, 50);
    expect([over(10, 10), over(110, 10), over(210, 10)]).toEqual([false, true, false]);
    frame(screen, 200);
    expect([over(110, 10), over(210, 10)]).toEqual([false, true]);
    // Twice as large around its middle: from 190 to 230.
    expect([over(185, 110), over(193, 110), over(227, 110), over(235, 110)]).toEqual([false, true, true, false]);
  });
});

test("the color around the page is that of the outermost box that covers it, and white without one", () => {
  const dark = signal(false);
  const app = (): UINode => jsx("div", { className: "outer", children: jsx("div", { className: dark.get() ? "app dark" : "app", children: jsx("p", { children: "a" }) }) });
  open(app, ".outer { height: 100vh; } .app { height: 100%; background-color: #102030; } .dark { background-color: rgba(0, 0, 0, 0.5); }", (screen) => {
    expect((screen.backdrop >>> 0).toString(16)).toBe("ff302010");
    dark.set(true);
    frame(screen);
    expect((screen.backdrop >>> 0).toString(16)).toBe("ff7f7f7f");
  });
  open(app, ".app { height: 50px; background-color: #102030; }", (screen) => { expect(screen.backdrop).toBe(-1); });
  // Phones whose screen is not of whole px: the box is a part of a unit less than it, and covers it all the same.
  for (const [across, down, scale] of [[1224, 2507, 3.25], [1080, 2201, 2.625], [1440, 3001, 3.5]] as const) {
    open(app, ".outer { height: 100vh; } .app { height: 100%; background-color: #102030; }", (screen) => { expect((screen.backdrop >>> 0).toString(16)).toBe("ff302010"); }, across / scale, down / scale, scale);
  }
});

// A clip that leaves nothing at the point is still nothing for what has a matrix inside it: turned around, it was all from the point to the box.
// The mark has its place out of the box, that is then looked into wherever the point is.
test("a touch out of a box that clips finds nothing of what is moved, turned or grown in it", () => {
  const app = (): UINode => jsx("div", { className: "app", children: jsx("div", { className: "outer", children: jsx("div", { className: "window", children: jsx("div", { id: "strip", className: "strip", onClick: (): void => {}, children: jsx("div", { className: "mark" }) }) }) }) });
  const css = ".app { height: 400px; } .mark { position: absolute; top: 0; left: 0; width: 5px; height: 5px; } .outer { padding-top: 200px; } .window { margin: 0 50px; width: 200px; height: 40px; overflow: hidden; border-radius: 20px; } .strip { height: 40px; width: 400px; ";
  const outers = ["", ".outer { transform: translateX(0.5px); }", ".outer { transform: scale(0.9); }"];
  for (const outer of outers) for (const move of ["translateX(-10.3px)", "translateX(-20.3%)", "rotate(2deg)", "scale(1.5)", "translate(-10px, 0)"]) {
    open(app, css + "transform: " + move + "; } " + outer, (screen) => {
      const id = (x: number, y: number): string => screen.holderOf(screen.at(x, y))?.element?.id ?? "";
      const found = [[150, 20], [150, 190], [150, 300], [20, 220], [280, 220], [20, 20], [290, 390]].map(([x, y]) => id(x!, y!)).join("");
      expect([outer, move, found, id(150, 220)]).toEqual([outer, move, "", "strip"]);
    });
  }
});

test("::placeholder says the color of the text a field shows while it is empty, and only of it", () => {
  const css = ":root{--soft:#b4aaa2} input{color:#112233} .soft::placeholder{color:var(--soft)} .own::placeholder, p{color:inherit} .late::-webkit-input-placeholder{color:#ff0000} .late.soft::placeholder{color:#00ff00 !important}";
  const field = (id: string, className: string, value = ""): UINode => jsx("input", { id, className, value, placeholder: "Name" });
  open(() => jsx("div", { children: [field("plain", ""), field("soft", "soft"), field("own", "own"), field("late", "soft late"), field("typed", "soft", "Ana")] }), css, (screen) => {
    const ink = (id: string): string => { const n = mem.readI32(styleOf(addressOf(named(screen, id).node + 1)), S_INK) >>> 0; return [n & 255, (n >> 8) & 255, (n >> 16) & 255].join(" "); };
    expect(["plain", "soft", "own", "late", "typed"].map(ink)).toEqual(["117 117 117", "180 170 162", "17 34 51", "0 255 0", "17 34 51"]);
  });
});

test("text-align places what a field shows, the hint and the value, while it fits", () => {
  const css = "input{display:block;width:200px;height:30px;padding:0 10px;border:0;font-size:16px} .center{text-align:center} .right{text-align:right}";
  const field = (id: string, className: string, value: string): UINode => jsx("input", { id, className, value, placeholder: "Name" });
  const long = "a text that is much wider than the field that shows it";
  open(() => jsx("div", { children: [field("left", "", "10"), field("center", "center", "10"), field("right", "right", "10"), field("hint", "center", ""), field("full", "right", long), field("wide", "center", long)] }), css, (screen) => {
    const sides = (id: string): number[] => {
      const n = addressOf(named(screen, id).node), text = n + NODE, left = mem.readI32(text, N_X) / PX;
      return [left - 10, 210 - left - mem.readI32(text, N_W) / PX].map(Math.round);
    };
    expect(sides("left")[0]).toBe(0);
    for (const id of ["center", "hint"]) { const [before, after] = sides(id); expect(before).toBeGreaterThan(50); expect(Math.abs(before - after)).toBeLessThanOrEqual(1); }
    expect(sides("right")[1]).toBe(0);
    expect([sides("full")[0], sides("wide")[0]]).toEqual([0, 0]);
  });
});

test("what scrolls ends at a whole px", () => {
  open(() => jsx("div", { id: "list", className: "list", children: jsx("div", { className: "tall" }) }), ".list { height: 100px; overflow-y: auto } .tall { height: 241.7px }", (screen) => {
    expect(scrollRoom(addressOf(named(screen, "list").node), N_Y) / PX).toBe(142);
  });
});
