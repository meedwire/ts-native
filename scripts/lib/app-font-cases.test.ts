import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import { parse } from "@meedwire/ts-native-ui-css";
import { ScenePage } from "../../packages/ts-native-ui-test/src/scene-page";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { ExamplePage } from "./example-page";

// Casos do motor que so aparecem com uma fonte do app: abrir a tela registra a Montserrat dela.
let opened: ExamplePage | undefined;
beforeAll(async () => { opened = await ExamplePage.open(resolve(import.meta.dir, "../../fixtures/screens/css-look/ui.tsx"), 480, 640, undefined); });
afterAll(() => opened?.close());

test("font-variant: tabular-nums gives every digit the same width", () => {
  // Montserrat, do app: os algarismos do Roboto ja tem a mesma largura.
  const line = (id: string, value: string) => jsx("div", { children: jsx("span", { id, className: "n", value }) });
  const page = new ScenePage(jsx("div", { children: [line("ones", "1111"), line("eights", "8888")] }), parse(".n { display: inline-block; font-family: Montserrat; font-size: 20px; font-variant: tabular-nums; }"), 400, 100, 1, {});
  const [ones, eights] = [page.elements("#ones")[0], page.elements("#eights")[0]];
  expect(ones?.box.width).toBe(eights?.box.width ?? 0);
});

test("a text 1/64 px wider than its box still fits in one line", () => {
  const page = new ScenePage(jsx("div", { className: "o", children: jsx("span", { value: "1h 58 · 5 pessoas" }) }), parse(".o { width: 98.54px; font-family: Montserrat; font-size: 12px; }"), 400, 100, 1, {});
  expect(page.lines().length).toBe(1);
});
