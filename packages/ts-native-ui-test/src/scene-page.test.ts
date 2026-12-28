import { expect, test } from "bun:test";
import { parse } from "@meedwire/ts-native-ui-css";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { ScenePage } from "./scene-page";

test("o toque num campo é do campo, com uma linha ou com várias", () => {
  const page = new ScenePage(jsx("div", { children: [jsx("input", { id: "one" }), jsx("textarea", { id: "many", rows: 3 }), jsx("p", { id: "plain", children: "x" })] }), parse("div { display: flex; flex-direction: column; } input, textarea, p { height: 60px; margin: 0; }"), 300, 300, 1, {});
  expect([30, 90, 150].map((y) => { const { handled, currentTarget } = page.tap(20, y); return [handled, currentTarget]; })).toEqual([[true, "#one"], [true, "#many"], [false, ""]]);
});
