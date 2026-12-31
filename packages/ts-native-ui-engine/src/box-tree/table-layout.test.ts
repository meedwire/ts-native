// Tables whose texts change one at a time: laying out the change has to give what laying out the whole page gives, and to cost only what it changes.
import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { jsx, signal, type UINode } from "@meedwire/ts-native-ui";
import { sceneApiHtmlToUiNode } from "@meedwire/ts-native-ui-test/scene-api";
import { loadSheet } from "./cascade";
import { clearTree, Composer } from "./compose";
import { boxesArranged } from "./layout";
import { layoutTree } from "./out-of-flow";
import { StyleBook } from "./styles";
import { bordersShared, gridOf } from "./table-borders";
import { useTables } from "./table-layout";
import { AUTO, B_STALE, F_NONE, N_AUTO, N_BITS, N_CONTAINER, N_H, N_SPAN, N_TEXT, N_W, N_X, N_Y, NODE, PX, S_FILL, S_FLAGS, S_LINES, styleOf, styleCountOf } from "./tables";
import { measureText } from "./text";
import { P_ELEMENT, Tree } from "./tree";
import { layoutChange } from "./update";

const WIDTH = 400 * PX, HEIGHT = 600 * PX;
let seed = 1;
function random(n: number): number { seed = (seed * 48271) % 2147483647; return seed % n; }
function pick(options: string[]): string { return options[random(options.length)]!; }
function words(most: number): string { let t = ""; for (let i = random(most); i >= 0; i--) t += pick(["a", "the", "long", "word", "sentence", "of", "seven", "extraordinarily"]) + (i > 0 ? " " : ""); return t; }
function some(of: string[], most: number): string { let out = ""; for (let i = random(most); i > 0; i--) out += pick(of) + ";"; return out; }
const TABLE = ["width:100%", "width:300px", "height:200px", "border-spacing:0", "border-spacing:4px 7px", "display:inline-table", "border:2px solid red", "min-width:250px", "margin:0 auto", "table-layout:fixed", "table-layout:fixed;width:300px", "caption-side:bottom", "border-collapse:collapse", "border-collapse:collapse", "border-collapse:collapse;border:5px dashed blue", "box-sizing:content-box;border-collapse:collapse;width:200px", "box-sizing:content-box;border-collapse:collapse;height:150px;max-width:90px"];
const ROW = ["height:40px", "height:50%", "vertical-align:top", "vertical-align:bottom", "background-color:red", "display:none", "position:relative;top:3px", "border:3px solid blue", "border-bottom:4px double red", "border-top:hidden"];
const SPANS = ["", "", "", "", "", ' colspan="2"', ' colspan="3"', ' rowspan="2"', ' rowspan="3"', ' rowspan="0"', ' rowspan="2" colspan="2"'], COLUMNS = ["", "", "", "", `<colgroup><col style="width:60px"><col></colgroup>`, `<col span="2" style="width:20%">`, `<col style="border:6px solid red"><col>`, `<colgroup span="6"></colgroup>`];
const CELL = ["width:80px", "width:30%", "width:20%", "min-width:70px", "max-width:50px", "height:30px", "padding:3px 9px", "vertical-align:middle", "vertical-align:baseline", "vertical-align:top", "white-space:nowrap",
  "font-size:20px", "border:1px solid red", "border:4px solid red", "border-left:7px ridge red", "border-bottom:hidden", "display:none", "position:relative;left:2px", "display:block", "display:flex"];
function inside(depth: number): string {
  const kind = random(6);
  if (kind === 0) return `<div>${words(4)}</div><div style="height:50%;margin:3px">${words(2)}</div>`;
  if (kind === 1 && depth > 0) return table(depth - 1);
  if (kind === 2) return `${words(3)} <b>${words(2)}</b><div style="position:absolute">${words(2)}</div>`;
  return words(6);
}
function rows(depth: number): string {
  let out = "";
  for (let i = random(4); i >= 0; i--) {
    out += `<tr style="${some(ROW, 2)}">`;
    for (let j = random(4); j >= 0; j--) out += `<td${pick(SPANS)} style="${some(CELL, 3)}">${inside(depth)}</td>`;
    out += "</tr>";
  }
  return out;
}
function table(depth: number): string {
  let out = `<table style="${some(TABLE, 3)}">${random(4) === 0 ? `<caption style="${some(CELL, 1)}">${words(5)}</caption>` : ""}${pick(COLUMNS)}`;
  for (let i = random(3); i >= 0; i--) { const group = pick(["thead", "tbody", "tbody", "tfoot"]); out += `<${group} style="${some(ROW, 2)}">${rows(depth)}</${group}>`; }
  return out + "</table>";
}
function boxes(root: number): number[] {
  const out: number[] = [];
  for (let n = root, end = root + mem.readI32(root, N_SPAN) * NODE; n < end;) {
    const hidden = (mem.readI32(styleOf(n), S_FLAGS) & F_NONE) !== 0;
    for (const at of [N_X, N_Y, N_W, N_H]) out.push(hidden ? 0 : mem.readI32(n, at));
    n += hidden ? mem.readI32(n, N_SPAN) * NODE : NODE;
  }
  return out;
}
function forget(root: number): void {
  for (let n = root, end = root + mem.readI32(root, N_SPAN) * NODE; n < end; n += NODE) {
    mem.writeI32(n, N_BITS, (mem.readI32(n, N_BITS) & (128 | 512 | 1024)) | B_STALE);
    for (const at of [N_X, N_Y, N_H]) mem.writeI32(n, at, 0);
    for (const at of [N_W, N_AUTO, N_CONTAINER]) mem.writeI32(n, at, AUTO);
  }
}
// The reader of HTML of the scenes does not know `style`: each one is a class.
function pageOf(html: string, css = ""): number {
  useTables();
  clearTree();
  const styles: string[] = [], classed = html.replace(/ style="([^"]*)"/g, (_, style: string) => { styles.push(style); return ` class="s${styles.length}"`; }), sheet = css + styles.map((style, i) => `.s${i + 1}{${style}}`).join("");
  const book = new StyleBook(loadSheet(parse(sheet), 400, 600), { width: 400, height: 600, rootFontSize: 16, time: 0 }), root = new Composer(book, () => {}).page(sceneApiHtmlToUiNode(classed));
  layoutTree(root, WIDTH, HEIGHT);
  return root;
}
function change(root: number, n: number, text: string): number { measureText(mem.readI32(n, N_TEXT), text, 0, 0); return layoutChange(root, n, WIDTH, HEIGHT); }
function textsOf(root: number): number[] {
  const out: number[] = [];
  for (let n = root; n < root + mem.readI32(root, N_SPAN) * NODE; n += NODE) if (mem.readI32(n, N_TEXT) !== 0) out.push(n);
  return out;
}

test("a changed text gives the same boxes as laying out everything", () => {
  const wrong: string[] = [];
  for (let t = 1; t <= 600; t++) {
    seed = t * 7919;
    const html = table(1), root = pageOf(`<div id="top">${html}</div>`), texts = textsOf(root);
    for (let k = 0; k < 5 && texts.length > 0; k++) {
      change(root, texts[random(texts.length)]!, words(8));
      const got = boxes(root);
      forget(root);
      layoutTree(root, WIDTH, HEIGHT);
      const want = boxes(root), at = got.findIndex((v, i) => v !== want[i]);
      if (at >= 0) { wrong.push(`seed ${t} change ${k} node ${at >> 2} field ${at & 3}: ${got[at]} != ${want[at]} ${html}`); break; }
    }
  }
  expect(wrong.length + " " + wrong.sort((a, b) => a.length - b.length).slice(0, 3).join("\n")).toBe("0 ");
}, 60_000);

test("a text of a cell costs its row, and one that widens its column costs that column", () => {
  let body = "";
  for (let i = 0; i < 1000; i++) body += `<tr><td>name ${i}</td><td>${i}</td><td>some more words</td></tr>`;
  const root = pageOf(`<table><thead><tr><th>Product name</th><th>Amount</th><th>More about it</th></tr></thead><tbody>${body}</tbody></table>`), texts = textsOf(root), cell = texts[3 + 500 * 3 + 1]!;
  const cost = (text: string): number => { const before = boxesArranged; change(root, cell, text); return boxesArranged - before; };
  // The cell, its row, the group and the table, that reads again what the cells ask.
  expect(cost("77")).toBe(4);
  // As wide as it was: the cell and its row.
  expect(cost("77")).toBe(2);
  // The cells of the column, the rows, the group of each and the table.
  expect(cost("1234567890")).toBeLessThanOrEqual(1001 * 2 + 5);
  expect(cost("77")).toBeLessThanOrEqual(1001 * 2 + 5);
});

// The boxes, their looks and the borders that won on each edge of the tables.
let shared = 0;
function look(root: number): number[] {
  const out = boxes(root);
  for (let n = root, end = root + mem.readI32(root, N_SPAN) * NODE; n < end; n += NODE) {
    const s = styleOf(n), grid = gridOf(n);
    if ((mem.readI32(s, S_FLAGS) & F_NONE) !== 0) { n += (mem.readI32(n, N_SPAN) - 1) * NODE; continue; }
    out.push(mem.readI32(s, S_FILL), mem.readI32(s, S_LINES));
    if (grid === 0) continue;
    const edges: number[] = [];
    for (let i = (mem.readI32(grid, 4) + 1) * (mem.readI32(grid, 8) + 1) * 4 - 1; i >= 0; i--) edges.push(mem.readI32(grid, 48 + i * 4));
    // One that lost all of its borders keeps the room for them.
    if (edges.some((word, i) => i % 2 === 0 && (word & 4080) !== 0)) { out.push(...edges); shared += 1; }
  }
  return out;
}
interface Part { tag: string; css: string; active: string; on: boolean; span: number; words: string; inside: Part[] }
const BORDERS = ["border:1px solid red", "border:2px dashed blue", "border:5px solid green", "border-left:4px solid red", "border-top:3px double blue", "border-bottom:hidden", "border:0", "border:4px solid #ff000080"];
const SHAPES = ["padding:4px", "width:60px", "height:30px", "background-color:red", "display:none", "position:relative", "vertical-align:bottom"];
const WAYS = ["border-collapse:collapse", "border-collapse:collapse", "border-collapse:separate", "table-layout:fixed;width:200px", "border-spacing:5px", "display:block", "caption-side:bottom", "box-sizing:content-box;width:200px", "box-sizing:content-box;height:150px;max-width:90px"];
function part(tag: string, some_: string[], inside: Part[]): Part {
  return { tag, css: some(some_, 3), active: some(some_, 2), on: false, span: tag === "td" && random(5) === 0 ? 2 : 1, words: tag === "td" ? pick(["", "a", "some words"]) : "", inside };
}
function parts(depth: number): Part {
  const inside: Part[] = [], shaped = BORDERS.concat(SHAPES);
  if (random(3) === 0) inside.push(part("caption", shaped, []));
  if (random(3) === 0) inside.push(part("colgroup", BORDERS, [part("col", BORDERS, []), part("col", BORDERS, [])]));
  for (let g = random(2); g >= 0; g--) {
    const rows: Part[] = [];
    for (let r = random(4); r >= 0; r--) {
      const cells: Part[] = [];
      for (let c = random(4); c >= 0; c--) cells.push(part("td", shaped, depth > 0 && random(8) === 0 ? [parts(0)] : []));
      rows.push(part("tr", shaped, cells));
    }
    inside.push(part(pick(["thead", "tbody", "tbody", "tfoot"]), shaped, rows));
  }
  return part("table", WAYS.concat(BORDERS), inside);
}
function allParts(p: Part, out: Part[]): Part[] { out.push(p); for (const c of p.inside) allParts(c, out); return out; }

test("a border and a style that change give what the page made with them gives", () => {
  const wrong: string[] = [];
  let both = 0;
  for (let t = 1; t <= 500 && wrong.length < 3; t++) {
    seed = t * 6967;
    const root = parts(1), every = allParts(root, []), rows = signal(9), css = every.map((p, i) => `.p${i}{${p.css}}.p${i}:active{${p.active}}`).join("") + "td{padding:1px}";
    const build = (p: Part, on: boolean, most: number): UINode => {
      const children: UINode[] = p.inside.slice(0, p.tag === "tbody" ? most : p.inside.length).map((c) => build(c, on, most));
      if (p.words !== "") children.push(p.words);
      return jsx(p.tag, { className: `p${every.indexOf(p)}${on && p.on ? " on" : ""}`, colSpan: p.tag === "td" ? p.span : undefined, rowSpan: p.tag === "td" && p.words === "a" ? p.span : undefined, onClick: () => {}, children });
    };
    const bookOf = (text: string): StyleBook => new StyleBook(loadSheet(parse(text), 400, 600), { width: 400, height: 600, rootFontSize: 16, time: 0 });
    useTables();
    clearTree();
    const live = new Tree(bookOf(css), 400, 600), Page = (): UINode => build(root, false, rows.get());
    live.mount(jsx("div", { children: jsx(Page, {}) }));
    for (let step = 0; step < 6; step++) {
      const p = every[random(every.length)]!, place = live.places.find((one) => one.kind === P_ELEMENT && one.element?.className === `p${every.indexOf(p)}`);
      if (random(5) === 0 && every.every((one) => !one.on)) { rows.set(random(4)); live.update(); }
      else if (place !== undefined) { p.on = !p.on; live.setState(place, p.on ? 2 : 0, 2); }
      live.layout();
    }
    const got = look(live.root), before = shared;
    live.unmount();
    clearTree();
    const other = new Tree(bookOf(css.split(":active").join(".on")), 400, 600);
    other.mount(jsx("div", { children: jsx(() => build(root, true, rows.get()), {}) }));
    const want = look(other.root), at = got.length === want.length ? got.findIndex((v, i) => v !== want[i]) : -2;
    if (shared > before) both += 1;
    if (at !== -1) wrong.push(`seed ${t} at ${at}: ${got[at]} != ${want[at]} ${got.length} ${want.length}`);
    other.unmount();
  }
  expect(wrong).toEqual([]);
  expect(both).toBeGreaterThan(80);
}, 60_000);

test("a border costs the rows beside it, and one that only looks different costs no other cell", () => {
  useTables();
  clearTree();
  const styles = styleCountOf(), css = "table{border-collapse:collapse}td{padding:2px;border:1px solid red}tr:active{border-bottom:5px solid blue}td:active{border-color:blue;border-style:double}", rows: UINode[] = [];
  for (let i = 0; i < 1000; i++) rows.push(jsx("tr", { className: `r${i}`, onClick: () => {}, children: [jsx("td", { className: `c${i}`, onClick: () => {}, children: `name ${i}` }), jsx("td", { children: `${i}` })] }));
  const live = new Tree(new StyleBook(loadSheet(parse(css), 400, 600), { width: 400, height: 600, rootFontSize: 16, time: 0 }), 400, 600);
  live.mount(jsx("table", { children: jsx("tbody", { children: rows }) }));
  live.layout();
  // A cell wears its borders while it is measured, and keeps the style of all the others.
  expect(styleCountOf() - styles).toBeLessThan(20);
  const cost = (name: string, set: number): number => {
    const before = boxesArranged;
    live.setState(live.places.find((one) => one.kind === P_ELEMENT && one.element?.className === name)!, set, 2);
    live.layout();
    return boxesArranged - before;
  };
  // The two rows and their four cells, the group, the table and, as it is taller, the page with the table once more.
  expect([cost("r500", 2), cost("r500", 0)]).toEqual([10, 10]);
  // One as wide as the others moves nothing: its row, the group and the table.
  expect([cost("c500", 2), cost("c500", 0)]).toEqual([5, 5]);
  live.unmount();
});

test("a text says nothing about the borders the cells share: only a border, a row or a column does", () => {
  let body = "";
  for (let i = 0; i < 1000; i++) body += `<tr><td>name ${i}</td><td>${i}</td><td>some more words</td></tr>`;
  const root = pageOf(`<table><tbody>${body}</tbody></table>`, "table{border-collapse:collapse}td{border:1px solid red}"), cell = textsOf(root)[500 * 3 + 1]!;
  const cost = (text: string): number[] => { const boxes = boxesArranged, shared = bordersShared; change(root, cell, text); return [boxesArranged - boxes, bordersShared - shared]; };
  // The cell, its row, the group and the table, as in one whose cells have their own.
  expect(cost("77")).toEqual([4, 0]);
  expect(cost("77")).toEqual([2, 0]);
  // A wider column is laid out again, with the borders it had.
  expect(cost("1234567890")[1]).toBe(0);
});
