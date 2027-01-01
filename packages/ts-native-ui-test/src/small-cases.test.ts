import { expect, test } from "bun:test";
import { parse } from "@meedwire/ts-native-ui-css";
import { signal } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { fontExtraAdvanceSlot } from "@meedwire/ts-native-ui-engine/text/translit";
import { ScenePage } from "./scene-page";

// Defeitos do motor achados por telas de apps de verdade, no menor caso.
const undrawn = (letters: string): string[] => [...letters].filter((letter) => fontExtraAdvanceSlot(letter.codePointAt(0) ?? 0) < 0);

test("the dash, the quotes, the ellipsis and the arrow of the app have a drawing", () => {
  expect(undrawn("—›‹“”…")).toEqual([]);
});

test("the symbols of the app have a drawing", () => {
  expect(undrawn("⌘✓⋮")).toEqual([]);
});

test("text-overflow: ellipsis keeps the line inside its box", () => {
  const page = new ScenePage(jsx("div", { className: "o", children: jsx("span", { value: "Hambúrguer artesanal da casa" }) }), parse(".o { width: 100px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }"), 400, 100, 1, {});
  const dots = page.lines().find((line) => line.text === "…");
  expect(dots === undefined ? 999 : dots.x + dots.width).toBeLessThanOrEqual(100);
});

test("overflow: hidden on a shrunk text clips its own line", () => {
  const page = new ScenePage(jsx("div", { className: "r", children: [jsx("p", { className: "o", children: "Hambúrguer artesanal da casa" }), jsx("p", { className: "k", children: "R$ 32,90" })] }), parse(".r { display: flex; width: 160px; } .o { flex: 1 1 0px; min-width: 0; white-space: nowrap; overflow: hidden; } .k { flex-shrink: 0; }"), 400, 100, 1, {});
  const line = page.lines()[0];
  expect(line === undefined ? 999 : line.clip.x + line.clip.width).toBeLessThanOrEqual(160);
});

test("an input with width: 100% keeps its own width inside a box that shrinks to fit", () => {
  const page = new ScenePage(jsx("div", { className: "o", children: jsx("div", { id: "fit", className: "r", children: jsx("input", { className: "i" }) }) }), parse(".o, .r { display: flex; } .o { width: 600px; } .i { flex: 1 1 0px; width: 100%; min-width: 0; border: 0; padding: 0; margin: 0; }"), 700, 100, 1, {});
  expect(page.elements("#fit")[0]?.box.width ?? 0).toBeGreaterThan(100);
});

test("an auto margin takes the free space of a column-reverse box", () => {
  const page = new ScenePage(jsx("div", { className: "o", children: jsx("div", { id: "talk", className: "t" }) }), parse(".o { display: flex; flex-direction: column-reverse; height: 200px; } .t { height: 40px; margin-bottom: auto; }"), 400, 300, 1, {});
  expect(page.elements("#talk")[0]?.box.y).toBe(0);
});

test("the width attribute of an svg counts inside a column that shrinks to fit", () => {
  const page = new ScenePage(jsx("div", { className: "o", children: jsx("div", { className: "c", children: jsx("svg", { id: "icon", width: 176, height: 176, viewBox: "0 0 24 24" }) }) }), parse(".o, .c { display: flex; flex-direction: column; } .o { align-items: center; }"), 400, 300, 1, {});
  expect(page.elements("#icon")[0]?.box.width).toBe(176);
});

test("the stroke-width attribute of a path sets the width of its line", () => {
  const line = jsx("path", { d: "M4 12H20", stroke: "#000000", "stroke-width": 2 });
  const page = new ScenePage(jsx("div", { children: jsx("svg", { width: 240, height: 240, viewBox: "0 0 24 24", children: line }) }), parse("div { background: #ffffff; } svg { display: block; width: 240px; height: 240px; }"), 240, 240, 1, {});
  const pixels = page.pixels();
  let dark = 0;
  for (let y = 0; y < 240; y++) if ((pixels[(y * 240 + 120) * 4] ?? 255) < 128) dark++;
  expect(dark).toBe(20);
});

// What is red at the left edge, in rows of 20 px.
const red = (page: ScenePage): number[] => {
  const pixels = page.pixels();
  return [0, 20, 40, 60, 80, 100, 120].filter((y) => (pixels[((y + 10) * 200 + 5) * 4] ?? 0) > 100 && (pixels[((y + 10) * 200 + 5) * 4 + 1] ?? 255) < 100);
};
const LEAVING = "@keyframes in { from { opacity: 0.8; } to { opacity: 1; } } @keyframes out { from { opacity: 1; } to { opacity: 0.8; } } .out { animation: out 500ms both; } ";

test("a menu that turns to the other side in the frame it opens in is drawn only there", () => {
  const open = signal(false), tall = signal(0);
  const Menu = () => jsx("div", { className: "a", children: [
    open.get() ? jsx("div", { className: "back", onLayout: (event: { height: number }) => tall.set(event.height) }) : null,
    open.get() ? jsx("div", { className: tall.get() === 0 ? "m up" : "m", leaveClassName: "out" }) : null,
  ] });
  const page = new ScenePage(jsx("div", { className: "page", children: jsx(Menu, {}) }), parse(LEAVING + `.page { padding-top: 60px; height: 80px; background: #ffffff; } .a { position: relative; height: 20px; }
    .back { position: fixed; top: 0; left: 0; right: 0; bottom: 0; } .m { position: absolute; top: 100%; width: 40px; height: 20px; background: #ff0000; animation: in 160ms; } .up { top: auto; bottom: 100%; }`), 200, 140, 1, {});
  open.set(true);
  for (const _ of [1, 2, 3]) { page.wait(16); expect(red(page)).toEqual([80]); }
  open.set(false);
  page.wait(100);
  expect(red(page)).toEqual([80]);
  page.wait(600);
  expect(red(page)).toEqual([]);
});

test("a notice that leaves while another one arrives still has its way out", () => {
  const shown = signal(["one", "two"]);
  const Notices = () => jsx("div", { children: shown.get().map((name) => jsx("div", { className: "n " + name, leaveClassName: "out" })) });
  const page = new ScenePage(jsx(Notices, {}), parse(LEAVING + ".n { position: absolute; left: 0; width: 40px; height: 20px; background: #ff0000; } .one { top: 0; } .two { top: 40px; } .three { top: 80px; }"), 200, 140, 1, {});
  shown.set(["two", "three"]);
  page.wait(100);
  expect(red(page)).toEqual([0, 40, 80]);
  page.wait(600);
  expect(red(page)).toEqual([40, 80]);
});
