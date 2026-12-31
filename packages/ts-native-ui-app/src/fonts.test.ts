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
import { rasterizeGlyph } from "./font-bake/raster";
import { readTtf } from "./font-bake/ttf-reader";
import { clearCopies, copyCount, sheetHeight, SHEET_WIDTH } from "@meedwire/ts-native-ui-engine/box-tree/ink";
import { loadSheet } from "@meedwire/ts-native-ui-engine/box-tree/cascade";
import { clearTree, nodeEnd } from "@meedwire/ts-native-ui-engine/box-tree/compose";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { QUAD } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { fillSheet, rasterize } from "@meedwire/ts-native-ui-engine/box-tree/raster";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { StyleBook, kindList } from "@meedwire/ts-native-ui-engine/box-tree/styles";
import { NODE, N_H, N_TEXT, N_W, PX } from "@meedwire/ts-native-ui-engine/box-tree/tables";
import { Tree } from "@meedwire/ts-native-ui-engine/box-tree/tree";

afterAll(clearTree);
test("the first family of the list that exists", () => {
  const face = registerAppFontFace("My Font", 400, "normal", {
    metrics: fontFaceMetrics(FONT_FACE_SANS_SERIF), points: [], fallbackGlyphCount: 0, missingGlyphCount: 0,
  });
  const faceOf = (css: string): number => {
    clearTree();
    const tree = new Tree(new StyleBook(loadSheet(parse(`.t{${css}}`), 400, 700), { width: 400, height: 700, rootFontSize: 16, time: 0 }), 400, 700);
    tree.mount(jsx("div", { className: "t", children: "text" }));
    return kindList.findLast((k) => k.node.className === "t")!.style.face;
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

// How far the letters on the screen are from those of the font at that size, in parts of their ink. BLACK: what a page shows, white where it is empty.
const roboto = readTtf(new Uint8Array(readFileSync(defaultFallbackFontPath(400)))), quads = reserveRegion(100 * QUAD);
let sheet = { width: SHEET_WIDTH, height: sheetHeight, data: new Uint8Array(SHEET_WIDTH * sheetHeight) };
function drawn(letter: string, css: string, density: number, width: number, height: number): Uint8Array {
  const screen = new Screen(jsx("div", { className: "t", children: letter }), parse(`.t { position: absolute; left: 10px; top: 10px; color: #000; font-family: Roboto; ${css} }`), width / density, height / density, density);
  screen.frame(16);
  const count = screen.paint(quads, 100);
  if (copyCount > 0) sheet = fillSheet(sheet);
  clearCopies();
  const pixels = rasterize(quads, count, width, height, sheet, [255, 255, 255]);
  return Uint8Array.from({ length: width * height }, (_, i) => 255 - pixels[i * 4]!);
}
function apartFromFont(letter: string, px: number, density: number): number {
  const width = px * 2, height = px * 2, got = drawn(letter, `font-size: ${px / density}px; line-height: 1;`, density, width, height);
  const glyph = rasterizeGlyph(roboto.glyphOutline(roboto.cmap.get(letter.codePointAt(0)!)!)!, px / roboto.unitsPerEm)!;
  let least = Infinity, ink = 0;
  for (const value of glyph.pixels) ink += value;
  // Wherever it is, by whole px.
  for (let top = 0; top + glyph.height <= height; top++) for (let left = 10 * density + glyph.offsetX - 1; left <= 10 * density + glyph.offsetX + 1; left++) {
    let apart = 0, found = 0;
    for (let y = 0; y < glyph.height && apart < least; y++) for (let x = 0; x < glyph.width; x++) {
      const value = got[(y + top) * width + x + left] ?? 0;
      found += value;
      apart += Math.abs(value - glyph.pixels[y * glyph.width + x]!);
    }
    if (found > 0) least = Math.min(least, apart);
  }
  return least / ink;
}
test("a letter of any size is in focus: it is drawn at the px it has on the screen, and not stretched from another size", () => {
  // The two do not cut a curve in the same lines, which shows in a small letter. One stretched from 36 px was 0.1 to 0.2 apart.
  for (const [px, density] of [[14, 1], [28, 2], [42, 3], [128, 2], [200, 1]] as const) for (const letter of "0Rg") {
    const apart = apartFromFont(letter, px, density);
    expect(apart, `${letter} at ${px} px, ${density} in one: ${apart}`).toBeLessThan(px < 64 ? 0.04 : 0.01);
  }
});
