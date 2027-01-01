import { expect, test } from "bun:test";
import { parse } from "@meedwire/ts-native-ui-css";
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
