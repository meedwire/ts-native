// The app scrolls a box: at once or smoothly, from the click of a button beside it, and the box hears it.
import { afterAll, expect, test } from "bun:test";
import { parse } from "@meedwire/ts-native-ui-css";
import { scrollTo, type UINode, type UIScrollEvent } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { clearTree } from "./compose";
import { POINTER_DOWN, POINTER_MOVE, POINTER_UP, Screen } from "./screen";
import { PX } from "./tables";
import { P_ELEMENT } from "./tree";

// A page left open would show styles that another test starts over.
afterAll(() => { clearTree(); });

// Ten columns of 100 px in 300, and a button over them: 700 px to go.
const CSS = "#frame{position:relative;height:200px} #board{overflow-x:auto;display:flex;height:200px} .col{flex:none;width:100px;height:200px}"
  + "#next{position:absolute;right:0;top:80px;width:40px;height:40px} #both{overflow:auto;height:50px;width:50px} #wide{width:500px;height:400px} #shut{overflow:hidden;height:20px}";
interface Table { screen: Screen; told: number[]; clicks: string[]; at: () => number; frame: (after?: number) => void; click: (x: number, y: number, mouse: boolean) => void }
let clock = 1000;
function open(onNext: () => void, css = CSS): Table {
  clearTree();
  const told: number[] = [], clicks: string[] = [];
  const cols = Array.from({ length: 10 }, (_, i) => jsx("div", { className: "col", onClick: () => { clicks.push("c" + i); } }));
  const App = (): UINode => jsx("div", { children: [
    jsx("div", { id: "frame", children: [
      jsx("div", { id: "board", onScroll: (event: UIScrollEvent) => { told.push(event.scrollX); }, children: cols }),
      jsx("div", { id: "next", onClick: () => { clicks.push("next"); onNext(); } }),
    ] }),
    jsx("div", { id: "both", children: jsx("div", { id: "wide" }) }),
    jsx("div", { id: "shut", children: jsx("div", { style: { height: 90 } }) }),
  ] });
  const screen = new Screen(jsx(App, {}), parse(css), 300, 400, 1);
  const frame = (after = 16): void => { clock += after; screen.frame(clock); };
  const place = () => screen.tree.places.find((p) => p.kind === P_ELEMENT && p.element?.id === "board")!;
  frame();
  const click = (x: number, y: number, mouse: boolean): void => { screen.pointer(POINTER_DOWN, 1, x, y, clock, mouse); clock += 20; screen.pointer(POINTER_UP, 1, x, y, clock, mouse); };
  return { screen, told, clicks, at: () => place().x / PX, frame, click };
}
const named = (screen: Screen, id: string) => screen.tree.places.find((p) => p.kind === P_ELEMENT && p.element?.id === id)!;

test("at once: there in the same frame, told once, and no further than the contents", () => {
  const { at, frame, told } = open(() => {});
  scrollTo("#board", { left: 250 });
  frame(); frame();
  expect([at(), told]).toEqual([250, [250]]);
  scrollTo("#board", { left: 9000 }); frame(); frame();
  expect(at()).toBe(700);
  scrollTo("#board", { left: -5 }); frame(); frame();
  expect([at(), told]).toEqual([0, [250, 700, 0]]);
  // The same place, a box that is not there and one nobody can scroll: nothing happens.
  scrollTo("#board", { left: 0 }); scrollTo("#none", { left: 10 }); scrollTo("#shut", { top: 30 }); frame(); frame();
  expect(told.length).toBe(3);
});

test("smoothly: it starts where it was, also long after the last frame, and ends at the place", () => {
  const { at, frame, told, screen } = open(() => {});
  clock += 5000;
  scrollTo("#board", { left: 400, behavior: "smooth" });
  frame(); frame();
  expect(at()).toBeLessThan(150);
  const seen: number[] = [];
  for (let i = 0; i < 30; i++) { frame(); seen.push(at()); }
  expect(seen.every((x, i) => i === 0 || x >= seen[i - 1]!)).toBe(true);
  expect(at()).toBe(400);
  expect(told[told.length - 1]).toBe(400);
  // It asks for no more frames.
  for (let i = 0; i < 80; i++) frame();
  expect(screen.wake).toBeGreaterThan(clock + 1000);
});

test("both ways at the same time", () => {
  const { screen, frame } = open(() => {}), both = named(screen, "both");
  scrollTo("#both", { left: 200, top: 100, behavior: "smooth" });
  frame(); frame(); frame(64);
  expect(both.x / both.y).toBeCloseTo(2, 1);
  for (let i = 0; i < 30; i++) frame();
  expect([both.x / PX, both.y / PX]).toEqual([200, 100]);
  scrollTo("#both", { top: 20 }); frame();
  expect([both.x / PX, both.y / PX]).toEqual([200, 20]);
});

test("a second click while it goes is a click, with the mouse and with a finger beside the box", () => {
  for (const mouse of [true, false]) {
    let to = 0;
    const { at, frame, click, clicks } = open(() => { to += 100; scrollTo("#board", { left: to, behavior: "smooth" }); });
    click(280, 100, mouse); frame(); frame(80);
    expect(at()).toBeGreaterThan(0);
    click(280, 100, mouse);
    for (let i = 0; i < 40; i++) frame();
    expect([clicks, at()]).toEqual([["next", "next"], 200]);
    if (mouse) continue;
    // A finger on the box itself takes it, as it does with a throw.
    scrollTo("#board", { left: 600, behavior: "smooth" });
    frame(); frame(80);
    const held = at();
    click(20, 20, false);
    for (let i = 0; i < 40; i++) frame();
    expect(at()).toBeCloseTo(held, -1);
    expect(clicks.length).toBe(2);
  }
});

test("a finger that drags takes over, and the wheel too", () => {
  const { screen, at, frame } = open(() => {});
  scrollTo("#board", { left: 700, behavior: "smooth" });
  frame(); frame(); frame(48);
  const from = at();
  screen.pointer(POINTER_DOWN, 1, 200, 20, clock, false); clock += 16;
  screen.pointer(POINTER_MOVE, 1, 260, 20, clock, false); frame(200);
  expect(at()).toBeCloseTo(from - 52, -1);
  screen.pointer(POINTER_UP, 1, 260, 20, clock + 500, false); frame(600);
  scrollTo("#board", { left: 0 }); frame();
  scrollTo("#board", { left: 700, behavior: "smooth" }); frame(); frame(); frame(32);
  const there = at();
  screen.wheel(20, 20, 10, 0);
  for (let i = 0; i < 30; i++) frame();
  expect(at()).toBeCloseTo(there + 10, 0);
});

test("a box that snaps comes to rest where its contents ask", () => {
  const { at, frame } = open(() => {}, CSS + " #board{scroll-snap-type:x mandatory} .col{scroll-snap-align:start}");
  scrollTo("#board", { left: 230, behavior: "smooth" });
  for (let i = 0; i < 40; i++) frame();
  expect(at()).toBe(200);
});
