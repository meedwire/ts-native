// What is out of view costs nothing: a frame and a touch look at what is in view, however long the list is, and what they find is what a window
// tall enough to show everything finds.
import { afterAll, expect, test } from "bun:test";
import { parse } from "@meedwire/ts-native-ui-css";
import { computed, signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { clearTree } from "./compose";
import { SHEET_WIDTH, sheetHeight } from "./ink";
import { reserveRegion } from "./memory";
import { QUAD, nodesWalked } from "./paint";
import { rasterize } from "./raster";
import { Screen } from "./screen";
import { PX } from "./tables";
import { P_ELEMENT, type Place } from "./tree";

// A page left open would show styles that another test starts over.
afterAll(() => { clearTree(); });

const W = 300, H = 400, ROOM = 60000, quads = reserveRegion(ROOM * QUAD);
const sheet = { width: SHEET_WIDTH, height: sheetHeight, data: new Uint8Array(SHEET_WIDTH * sheetHeight) };
let clock = 0;
function open(app: UINode, css: string, height = H): Screen { clearTree(); const screen = new Screen(app, parse(css), W, height, 1); screen.frame(clock += 16); return screen; }
function named(screen: Screen, id: string): Place { return screen.tree.places.find((place) => place.kind === P_ELEMENT && place.element?.id === id)!; }
function idAt(screen: Screen, x: number, y: number): string { return screen.holderOf(screen.at(x, y))?.element?.id ?? ""; }

// A row as an app makes it: everything `position: relative`, as in React Native, a picture that fills its box, a target for the touch under everything.
const ROW = "div{position:relative;box-sizing:border-box;font-size:14px} #list{height:400px;overflow-y:auto} .row{height:50px;padding:8px;z-index:0;border-bottom:1px solid #000}"
  + ".under{position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1} .media{width:32px;height:32px} .fill{position:absolute;top:0;right:0;bottom:0;left:0;background:#0a0} .tight{line-height:12px}";
const row = (i: number): UINode => jsx("div", { id: "r" + i, className: "row", children: [
  jsx("div", { id: "u" + i, className: "under", onClick: () => {} }), jsx("div", { className: "media", children: jsx("div", { className: "fill" }) }), jsx("div", { className: "tight", children: "row " + i })] });
const list = (rows: number): UINode => jsx("div", { id: "list", children: jsx("div", { children: Array.from({ length: rows }, (_, i) => row(i)) }) });

test("a wheel, a frame and a touch look only at what is in view", () => {
  const cost = (rows: number): number => {
    const screen = open(list(rows), ROW);
    for (let i = 0; i < 20; i++) screen.wheel(100, 200, 0, rows);
    screen.frame(clock += 16);
    screen.paint(quads, ROOM);
    const before = nodesWalked;
    for (let i = 0; i < 10; i++) { screen.hover(100, 200); screen.wheel(100, 200, 0, 30); screen.frame(clock += 16); screen.paint(quads, ROOM); }
    return (nodesWalked - before) / 10;
  };
  const few = cost(300), many = cost(6000);
  expect(few).toBeLessThan(900);
  expect(many).toBeLessThan(few * 1.1);
});

test("the last rows of a very long list are there, and take the touch", () => {
  const screen = open(list(6000), ROW);
  screen.wheel(100, 200, 0, 1e6);
  screen.frame(clock += 16);
  expect(idAt(screen, 100, 375)).toBe("u5999");
  expect(idAt(screen, 100, 25)).toBe("u5992");
});

test("a box that is placed by one around the list stays when its row goes", () => {
  const css = "#page{position:relative} #list{height:400px;overflow-y:auto} .row{height:50px} .half{width:50px;overflow:hidden} .out{position:absolute;left:200px;top:300px;width:40px;height:40px} .fixed{position:fixed;left:250px;top:300px;width:40px;height:40px}";
  const plain = (i: number): UINode => jsx("div", { id: "r" + i, className: "row", children: i === 1 ? jsx("div", { className: "half", children: [jsx("div", { id: "out", className: "out", onClick: () => {} }), jsx("div", { id: "fixed", className: "fixed", onClick: () => {} })] }) : "row" });
  const screen = open(jsx("div", { id: "page", children: jsx("div", { id: "list", children: Array.from({ length: 200 }, (_, i) => plain(i)) }) }), css);
  for (const by of [0, 2000, 5000]) {
    screen.wheel(100, 200, 0, by);
    screen.frame(clock += 16);
    expect([idAt(screen, 210, 310), idAt(screen, 260, 310)]).toEqual(["out", "fixed"]);
  }
});

test("a box that gets out of its row, or back into it, is found where it is", () => {
  const far = signal(false);
  const css = "div{position:relative} #list{height:400px;overflow-y:auto} .row{height:50px} .tip{position:absolute;z-index:1;left:0;top:0;width:40px;height:40px} .far{top:3000px}";
  const plain = (i: number): UINode => jsx("div", { id: "r" + i, className: "row", onClick: () => {}, children: i === 1 ? jsx("div", { id: "tip", onClick: () => {}, className: computed(() => far.get() ? "tip far" : "tip") } as never) : "row" });
  const screen = open(jsx("div", { id: "list", children: Array.from({ length: 200 }, (_, i) => plain(i)) }), css);
  screen.wheel(100, 200, 0, 2900);
  screen.frame(clock += 16);
  const where = (): string => idAt(screen, 10, 50 + 3000 - named(screen, "list").y / PX + 10);
  expect(where()).toBe("r61");
  far.set(true); screen.frame(clock += 16);
  expect(where()).toBe("tip");
  far.set(false); screen.frame(clock += 16);
  expect(where()).toBe("r61");
});

let seed = 11;
function random(n: number): number { seed = (seed * 48271) % 2147483647; return seed % n; }
// The same page in a window that shows all of it, where nothing is out of view.
test("scrolled anywhere, a list of any boxes looks as it does whole", () => {
  const css = `div{box-sizing:border-box;font-size:14px} #list{position:relative;overflow:hidden auto;scrollbar-width:none} .rel{position:relative} .abs{position:absolute} .wrap{display:flex;flex-wrap:wrap} .back{display:flex;flex-direction:column-reverse}
    .z{position:relative;z-index:1} .z0{position:relative;z-index:0} .under{position:relative;z-index:-1} .clip{overflow:hidden} .moved{transform:translateY(-70px)} .gone{display:none} .up{margin-top:-60px} .shade{box-shadow:0 0 12px #000} .stick{position:sticky;top:0}`;
  let text = "";
  const looks = ["rel", "rel", "rel", "", "", "", "wrap", "z", "z0", "under", "clip", "gone", "up", "shade", "moved", "back"];
  const box = (depth: number): UINode => {
    const n = text.length, name = "b" + n, abs = depth > 0 && random(4) === 0, much = depth > 2 ? 0 : random(depth === 0 ? 5 : 4);
    text += "x";
    const kind = random(depth === 0 ? 3 : 2) === 0 ? looks[random(looks.length)]! : "rel";
    rules += `.${name}{width:${30 + random(80)}px;min-height:${10 + random(60)}px;background:#${(random(200) + 16).toString(16).padStart(2, "0")}${(random(200) + 16).toString(16).padStart(2, "0")}${(random(200) + 16).toString(16).padStart(2, "0")}${abs ? `;left:${random(60) - 20}px;top:${random(200) - 60}px` : ""}}`;
    return jsx("div", { id: name, className: `${name} ${abs ? "abs" : kind}`, onClick: () => {}, children: much === 0 ? (random(2) === 0 ? "t" + n : []) : Array.from({ length: much }, () => box(depth + 1)) });
  };
  let rules = "";
  const crop = (pixels: Uint8Array, from: number): Uint8Array => pixels.subarray(from * W * 4, (from + H) * W * 4);
  for (let turn = 0; turn < 8; turn++) {
    rules = ""; text = "";
    const start = seed;
    const make = (): UINode => { seed = start; rules = ""; text = ""; return jsx("div", { id: "list", children: jsx("div", { className: ["rel", "wrap", "", "back"][turn % 4]!, children: Array.from({ length: 70 }, () => box(0)) }) }); };
    make();
    const sheetOf = (tall: number): string => css + rules + `#list{height:${tall}px}`, TALL = 6000;
    const whole = open(make(), sheetOf(TALL), TALL);
    const all = rasterize(quads, whole.paint(quads, ROOM), W, TALL, sheet, [255, 255, 255]).slice();
    const names = new Map<string, string>();
    const spots = Array.from({ length: 200 }, () => [random(W), random(TALL)]);
    for (const [x, y] of spots) names.set(x + " " + y, idAt(whole, x!, y!));
    const after = seed, part = open(make(), sheetOf(H));
    seed = after;
    for (let k = 0; k < 14; k++) {
      part.wheel(100, 200, 0, random(3000) - 1400);
      part.frame(clock += 16);
      const from = named(part, "list").y / PX, seen = rasterize(quads, part.paint(quads, ROOM), W, H, sheet, [255, 255, 255]), wanted = crop(all, from);
      let wrong = 0;
      for (let i = 0; i < seen.length; i++) if (Math.abs(seen[i]! - wanted[i]!) > 2) wrong += 1;
      expect(wrong, `turn ${turn}, ${from} px`).toBe(0);
      for (const [x, y] of spots) if (y! >= from && y! < from + H) expect(idAt(part, x!, y! - from), `turn ${turn}, ${x} ${y}`).toBe(names.get(x + " " + y)!);
    }
  }
}, 60000);
