// Random trees in which texts change one at a time: laying out the change has to give what laying out everything gives.
import { afterAll, expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import type { UIElement } from "@meedwire/ts-native-ui";
import { sceneApiHtmlToUiNode } from "@meedwire/ts-native-ui-test/scene-api";
import { loadSheet } from "./cascade";
import { clearTree, Composer } from "./compose";
import { setPlainPaths } from "./layout";
import { layoutTree } from "./out-of-flow";
import { StyleBook } from "./styles";
import { AUTO, B_STALE, F_NONE, N_AUTO, N_BITS, N_CONTAINER, N_H, N_SPAN, N_TEXT, N_W, N_X, N_Y, NODE, PX, S_FLAGS, styleOf } from "./tables";
import { measureText } from "./text";
import { layoutChange } from "./update";

// A page left open would show styles that another test starts over.
afterAll(() => { clearTree(); });

let seed = 1;
function random(n: number): number { seed = (seed * 48271) % 2147483647; return seed % n; }
function pick(options: string[]): string { return options[random(options.length)]!; }
const words = ["a", "the", "long", "word", "sentence", "of", "seven", "extraordinarily"];
function words_(): string { let t = ""; for (let i = random(9); i >= 0; i--) t += pick(words) + (i > 0 ? " " : ""); return t; }
function declarations(): string {
  let out = "display:" + pick(["block", "block", "flex", "flex", "inline-block", "inline", "inline-flex"]) + ";";
  for (let i = random(5); i > 0; i--) {
    out += pick([
      "width:" + pick(["50%", "120px", "auto", "min-content", "max-content", "fit-content"]), "height:" + pick(["40px", "50%", "auto"]), "padding:" + pick(["4px", "3px 9px", "5%"]),
      "margin:" + pick(["6px", "-3px 0", "8px auto", "10px 0"]), "flex-direction:column", "flex-wrap:wrap", "flex:1", "flex:" + pick(["2", "1 1 40px", "0 0 50px", "0 1 30%", "1 0 auto", "0.4"]), "flex-shrink:0", "min-width:0", "min-width:60px", "max-width:90px",
      "align-items:" + pick(["center", "flex-start", "flex-end", "baseline"]), "justify-content:" + pick(["center", "space-between", "flex-end"]), "overflow:hidden", "gap:5px",
      "position:relative", "position:absolute", "position:absolute;top:3px;right:4px", "min-height:30px", "max-height:50px", "white-space:nowrap", "text-align:center", "aspect-ratio:2",
      "border:2px solid red", "box-sizing:border-box", "vertical-align:middle", "font-size:20px", "align-self:stretch", "display:none",
    ]) + ";";
  }
  return out;
}
let css = "", next = 0;
function markup(depth: number): string {
  let out = "";
  for (let i = random(4); i >= 0; i--) {
    if (depth === 0 || random(4) === 0) { out += words_(); if (random(2) === 0) out += "<b>" + words_() + "</b>"; continue; }
    const id = "n" + next++;
    css += "#" + id + "{" + declarations() + "}";
    out += `<div id="${id}">${markup(depth - 1)}</div>`;
  }
  return out;
}
function boxes(root: number): number[] {
  const out: number[] = [], end = root + mem.readI32(root, N_SPAN) * NODE;
  let n = root;
  while (n < end) {
    // Nothing inside a hidden box has a position.
    const hidden = (mem.readI32(styleOf(n), S_FLAGS) & F_NONE) !== 0;
    for (const at of [N_X, N_Y, N_W, N_H]) out.push(hidden ? 0 : mem.readI32(n, at));
    n += hidden ? mem.readI32(n, N_SPAN) * NODE : NODE;
  }
  return out;
}
function forget(root: number): void {
  const end = root + mem.readI32(root, N_SPAN) * NODE;
  for (let n = root; n < end; n += NODE) {
    mem.writeI32(n, N_BITS, (mem.readI32(n, N_BITS) & (128 | 512 | 1024)) | B_STALE);
    for (const at of [N_X, N_Y, N_H]) mem.writeI32(n, at, 0);
    for (const at of [N_W, N_AUTO, N_CONTAINER]) mem.writeI32(n, at, AUTO);
  }
}

test("a changed text gives the same boxes as laying out everything", () => {
  const wrong: string[] = [], width = 400, height = 600;
  let partial = 0, changes = 0;
  for (let t = 1; t <= 1500; t++) {
    seed = t * 7919;
    css = "";
    next = 0;
    clearTree();
    const html = `<div id="top">${markup(3)}</div>`, book = new StyleBook(loadSheet(parse(css), width, height), { width, height, rootFontSize: 16, time: 0 });
    const root = new Composer(book, (_e: UIElement, _n: number) => {}).page(sceneApiHtmlToUiNode(html)), texts: number[] = [];
    layoutTree(root, width * PX, height * PX);
    for (let n = root; n < root + mem.readI32(root, N_SPAN) * NODE; n += NODE) if (mem.readI32(n, N_TEXT) !== 0) texts.push(n);
    for (let k = 0; k < 4 && texts.length > 0; k++) {
      const n = texts[random(texts.length)]!;
      measureText(mem.readI32(n, N_TEXT), words_(), 0, 0);
      changes += 1;
      if (layoutChange(root, n, width * PX, height * PX) !== root) partial += 1;
      const got = boxes(root);
      forget(root);
      layoutTree(root, width * PX, height * PX);
      const want = boxes(root);
      setPlainPaths(0);
      forget(root);
      layoutTree(root, width * PX, height * PX);
      setPlainPaths(1);
      const slow = boxes(root), differs = slow.findIndex((v, i) => v !== want[i]);
      if (differs >= 0) { wrong.push(`seed ${t} change ${k} plain, node ${differs >> 2} field ${differs & 3}: ${want[differs]} != ${slow[differs]}`); break; }
      const at = got.findIndex((v, i) => v !== want[i]);
      if (at >= 0) { wrong.push(`seed ${t} change ${k} node ${at >> 2} field ${at & 3}: ${got[at]} != ${want[at]}`); break; }
    }
  }
  console.log(changes + " changes, " + partial + " partial, " + wrong.length + " wrong");
  expect(wrong.slice(0, 8)).toEqual([]);
}, 60_000);
