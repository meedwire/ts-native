// `font-family` is a list: the first family that exists is the one the text is in, but for the letters it does not have.
import { afterAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { jsx, type UINode } from "@meedwire/ts-native-ui";
import { registerAppFontFace } from "@meedwire/ts-native-ui-engine/text/app-fonts";
import { FONT_FACE_SANS_SERIF, FONT_FACE_SANS_SERIF_700, fontFaceMetrics } from "@meedwire/ts-native-ui-engine/text/faces";
import { bakeAppFont, defaultFallbackFontPath } from "./font-bake/bake";
import { loadSheet } from "@meedwire/ts-native-ui-engine/box-tree/cascade";
import { clearTree, nodeEnd } from "@meedwire/ts-native-ui-engine/box-tree/compose";
import { StyleBook, kindList } from "@meedwire/ts-native-ui-engine/box-tree/styles";
import { NODE, N_H, N_TEXT, N_W, PX } from "@meedwire/ts-native-ui-engine/box-tree/tables";
import { Tree } from "@meedwire/ts-native-ui-engine/box-tree/tree";

afterAll(clearTree);
test("the first family of the list that exists", () => {
  const face = registerAppFontFace("My Font", 400, "normal", {
    metrics: fontFaceMetrics(FONT_FACE_SANS_SERIF), baseSizePx: 48, ascentPx: 40, descentPx: 8, atlasWidth: 1, atlasHeight: 1, glyphs: [], atlasRleBase64: "", fallbackGlyphCount: 0, missingGlyphCount: 0,
  });
  const faceOf = (css: string): number => {
    clearTree();
    const tree = new Tree(new StyleBook(loadSheet(parse(`.t{${css}}`), 400, 700), { width: 400, height: 700, rootFontSize: 16, time: 0 }), 400, 700);
    tree.mount(jsx("div", { className: "t", children: "text" }));
    return kindList.find((k) => k.node.className === "t")!.style.face;
  };
  expect(faceOf("font-family:'My Font', Roboto, sans-serif")).toBe(face);
  expect(faceOf("font-family:'My Font'")).toBe(face);
  expect(faceOf("font-family:Nothing, 'My Font', sans-serif")).toBe(face);
  expect(faceOf("font-family:Roboto, 'My Font'")).toBe(FONT_FACE_SANS_SERIF);
  expect(faceOf("font-family:Nothing, sans-serif; font-weight:700")).toBe(FONT_FACE_SANS_SERIF_700);
  expect(faceOf("font-family:Nothing, Nobody")).toBe(FONT_FACE_SANS_SERIF);
});

// Quicksand 500 has no ⌘: it is that of Roboto, one em wide. Its line is 1.25 em; that of Roboto at 16 px, 17 above the baseline and 4 below.
test("a letter the face does not have comes from the default one, in a line with room for both", () => {
  const font = resolve(import.meta.dir, "../../../fixtures/screens/text-probe/assets/fonts/Quicksand_500Medium.ttf");
  registerAppFontFace("Quicksand", 500, "normal", bakeAppFont(new Uint8Array(readFileSync(font)), { fallbackTtf: new Uint8Array(readFileSync(defaultFallbackFontPath(500))), fallbackMaxCodepoint: 126, label: "Quicksand" }));
  const boxOf = (text: UINode, css = ""): number[] => {
    clearTree();
    const sheet = loadSheet(parse(`.t{position:absolute;font-family:Quicksand;font-weight:500;font-size:16px;${css}}`), 400, 700);
    const tree = new Tree(new StyleBook(sheet, { width: 400, height: 700, rootFontSize: 16, time: 0 }), 400, 700);
    tree.mount(jsx("div", { className: "t", children: text }));
    const at = tree.root + NODE;
    return [mem.readI32(at, N_W) / PX, mem.readI32(at, N_H) / PX];
  };
  expect(boxOf("⌘")).toEqual([16, 21]);
  expect(boxOf("⌘", "line-height:30px")).toEqual([16, 30]);
  expect(boxOf("a")[1]).toBe(20);
  // Only the line that has it.
  expect(boxOf("a b ⌘", "width:16px")).toEqual([16, 61]);
  expect(boxOf(["a b ", jsx("b", { children: "⌘" })], "width:16px")).toEqual([16, 61]);
  expect(boxOf("a ⌘ b", "width:16px;display:-webkit-box;-webkit-line-clamp:2;overflow:hidden")).toEqual([16, 41]);
});
