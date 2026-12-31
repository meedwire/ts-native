// Every case of the CSS conformance catalogue against the boxes measured in Chrome.
import { afterAll, expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import type { UIElement } from "@meedwire/ts-native-ui";
import { sceneApiHtmlToUiNode } from "@meedwire/ts-native-ui-test/scene-api";
import { caseCount, caseCss, caseHtml, caseIds, caseTolerance, caseViewportH, caseViewportW } from "../../../../fixtures/screens/css-conformance/cases.generated";
import { expectedBoxCase, expectedBoxCount, expectedBoxH, expectedBoxIds, expectedBoxW, expectedBoxX, expectedBoxY } from "../../../../fixtures/screens/css-conformance/expected";
import { loadSheet } from "./cascade";
import { clearTree, Composer } from "./compose";
import { layoutTree, pagePosition } from "./out-of-flow";
import { StyleBook } from "./styles";
import { useTables } from "./table-layout";
import { N_H, N_W, N_X, N_Y, PX } from "./tables";

// A page left open would show styles that another test starts over.
afterAll(() => { clearTree(); });

useTables();

function differences(index: number): string[] {
  const width = caseViewportW[index]!, height = caseViewportH[index]!, places = new Map<string, number>(), out: string[] = [];
  clearTree();
  const book = new StyleBook(loadSheet(parse(caseCss[index]!), width, height), { width, height, rootFontSize: 16, time: 0 });
  const composer = new Composer(book, (element: UIElement, node: number) => { if (element.id !== "") places.set(element.id, node); });
  const root = composer.page(sceneApiHtmlToUiNode(caseHtml[index]!));
  layoutTree(root, width * PX, height * PX);
  const tolerance = caseTolerance[index]! < 0 ? 0.05 : caseTolerance[index]!;
  for (let b = 0; b < expectedBoxCount; b++) {
    if (expectedBoxCase[b] !== index) continue;
    const id = expectedBoxIds[b]!, at = places.get(id.startsWith("#") ? id.slice(1) : id);
    if (at === undefined) { out.push(id + " missing"); continue; }
    const got = [pagePosition(root, at, N_X), pagePosition(root, at, N_Y), mem.readI32(at, N_W), mem.readI32(at, N_H)].map((v) => v / PX);
    const want = [expectedBoxX[b]!, expectedBoxY[b]!, expectedBoxW[b]!, expectedBoxH[b]!];
    if (got.some((v, i) => Math.abs(v - want[i]!) > tolerance)) out.push(`${id} ${got.map((v) => +v.toFixed(3)).join(",")} != ${want.join(",")}`);
  }
  return out;
}

for (let i = 0; i < caseCount; i++) test(caseIds[i]!, () => { expect(differences(i)).toEqual([]); });

// A block in an inline splits it: the block takes a line of its own, as wide as the block around the inline.
// Measured in Chrome.
test("blocks inside inlines", () => {
  const css = "p { margin: 0; height: 20px } .card { height: 30px } .row { display: flex }";
  const html = `<div><a><div class="card"></div><p></p></a><span><b><div class="card"></div></b></span><p class="row"><a><p></p></a></p></div>`;
  clearTree();
  const book = new StyleBook(loadSheet(parse(css), 320, 480), { width: 320, height: 480, rootFontSize: 16, time: 0 }), at: number[] = [], tags: string[] = [];
  const root = new Composer(book, (e: UIElement, node: number) => { at.push(node); tags.push(e.tagName); }).page(sceneApiHtmlToUiNode(html));
  layoutTree(root, 320 * PX, 480 * PX);
  const got = at.map((n, i) => [tags[i], mem.readI32(n, N_X) / PX, mem.readI32(n, N_Y) / PX, mem.readI32(n, N_W) / PX, mem.readI32(n, N_H) / PX].join(" "));
  expect(got.slice(0, 8)).toEqual(["div 0 0 320 100", "a 0 0 320 50", "div 0 0 320 30", "p 0 30 320 20", "span 0 50 320 30", "b 0 0 320 30", "div 0 0 320 30", "p 0 80 320 20"]);
});

// Chrome: the row asks for 40, its first item is as wide as its own edges, and the text box starts after them.
test("a box counts its own edges in the size it asks of its parent", () => {
  const css = ".page { display: flex; flex-direction: column; align-items: flex-start } .row { display: flex } .line { width: 0; box-sizing: border-box; border-left: 3px solid; padding-right: 7px; height: 5px } .box { width: 30px; height: 5px }";
  clearTree();
  const book = new StyleBook(loadSheet(parse(css), 320, 480), { width: 320, height: 480, rootFontSize: 16, time: 0 }), at: number[] = [];
  const root = new Composer(book, (_: UIElement, node: number) => { at.push(node); }).page(sceneApiHtmlToUiNode(`<div class="page"><div class="row"><div class="line"></div><div class="box"></div></div></div>`));
  layoutTree(root, 320 * PX, 480 * PX);
  expect(at.map((n) => [mem.readI32(n, N_X) / PX, mem.readI32(n, N_W) / PX])).toEqual([[0, 320], [0, 40], [0, 10], [10, 30]]);
});
