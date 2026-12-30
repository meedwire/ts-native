import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { computed, signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { firstDifferenceNow } from "./as-new";
import { nodeEnd } from "./compose";
import { kindOfNode } from "./restyle";
import { Screen } from "./screen";
import { N_H, N_W, N_X, N_Y, NODE, PX, S_FILL, styleOf } from "./tables";

// `html`, `body` and `:root`: what the page gives to what is in it, and to the window around.
const LEAF = ".leaf { height: 10px }";
function open(css: string, run: (screen: Screen, app: UINode) => void, app: UINode = jsx("div", { className: "leaf" }), width = 300, height = 400): void {
  const screen = new Screen(app, parse(LEAF + css), width, height, 1);
  screen.frame(16);
  try { run(screen, app); } finally { screen.tree.unmount(); }
}
function leaf(screen: Screen): number {
  for (let n = screen.root + NODE, end = nodeEnd(); n < end; n += NODE) if (kindOfNode(n).node.className === "leaf") return n;
  throw new Error("no leaf");
}
const boxOf = (n: number): number[] => [N_X, N_Y, N_W, N_H].map((at) => mem.readI32(n, at) / PX);
const color = (word: number): string => (word >>> 0).toString(16);

test("the rules of :root are of the page only, and not of the app as well", () => {
  open(":root { font-size: 20px; color: #112233 } .leaf { width: 2em }", (screen) => {
    expect(kindOfNode(leaf(screen)).style.fontSize).toBe(20);
    expect(boxOf(leaf(screen))).toEqual([0, 0, 40, 10]);
  });
  open("body { padding: 10px } :root { padding: 0 }", (screen) => { expect(boxOf(leaf(screen))).toEqual([10, 10, 280, 10]); });
  open(":root { --wide: 50px } .leaf { width: var(--wide) }", (screen) => { expect(boxOf(leaf(screen))[2]).toBe(50); });
});

test("rem follows the font of html, and is 16 px in it", () => {
  open("html { font-size: 62.5% } .leaf { width: 3rem }", (screen) => { expect(boxOf(leaf(screen))[2]).toBe(30); });
  open("html { font-size: 2rem } .leaf { width: 1rem }", (screen) => { expect(boxOf(leaf(screen))[2]).toBe(32); });
});

test("selectors see html and body above the app", () => {
  open("html > body > .leaf { width: 30px }", (screen) => { expect(boxOf(leaf(screen))[2]).toBe(30); });
  open("div > .leaf { width: 30px }", (screen) => { expect(boxOf(leaf(screen))[2]).toBe(300); });
  open(".leaf:only-child { width: 30px }", (screen) => { expect(boxOf(leaf(screen))[2]).toBe(30); });
  open("body > .leaf:first-child:last-child { width: 30px }", (screen) => { expect(boxOf(leaf(screen))[2]).toBe(30); });
});

test("a body as tall as the window puts the app in its middle", () => {
  open("body { min-height: 100vh; display: flex; align-items: center; justify-content: center } .leaf { width: 100px }", (screen) => { expect(boxOf(leaf(screen))).toEqual([100, 195, 100, 10]); });
  open("html, body { height: 100% } .leaf { height: 50% }", (screen) => { expect(boxOf(leaf(screen))[3]).toBe(200); });
  // A percentage of a height that nobody gave is none.
  open("body { height: 100% } .leaf { height: 50% }", (screen) => { expect(boxOf(leaf(screen))[3]).toBe(0); });
});

test("the background of body goes to the window, and that of html before it", () => {
  open("body { background: #102030 }", (screen) => {
    expect(color(screen.backdrop)).toBe("ff302010");
    expect(mem.readI32(styleOf(screen.root), S_FILL) >>> 24).toBe(0);
  });
  // Then body has its own, in its box.
  open("html { background: #102030 } body { background: #ffffff }", (screen) => {
    expect(color(screen.backdrop)).toBe("ff302010");
    expect(color(mem.readI32(styleOf(screen.root), S_FILL))).toBe("ffffffff");
  });
  open("body { background: rgba(0, 0, 0, 0.5) }", (screen) => { expect(color(screen.backdrop)).toBe("ff7f7f7f"); });
  open("", (screen) => { expect(screen.backdrop).toBe(-1); });
});

test("what a body may not do to the page: leave it, cut it or scroll on its own", () => {
  for (const rule of ["position: fixed", "position: absolute; top: 50px", "position: sticky", "overflow: hidden", "overflow: auto; height: 5px", "display: inline"]) {
    open(`body { ${rule} }`, (screen) => { expect(boxOf(leaf(screen))).toEqual([0, 0, 300, 10]); });
  }
});

test("a window of another size, dark, or a change in the app gives the same page as a new one", () => {
  const css = "body { padding: 10px } @media (min-width: 400px) { body { padding: 30px; background: #ff0000 } } @media (prefers-color-scheme: dark) { html { background: #000000 } } .leaf:last-child { width: 50% }";
  const more = signal(false), app = jsx("div", { children: [jsx("div", { className: "leaf" }), computed(() => more.get() ? jsx("div", { className: "leaf" }) : "")] });
  open(css, (screen) => {
    expect(boxOf(leaf(screen))).toEqual([0, 0, 140, 10]);
    screen.resize(500, 400, 1); screen.frame(32);
    expect(boxOf(screen.root + NODE)).toEqual([30, 30, 440, 10]);
    expect(color(screen.backdrop)).toBe("ff0000ff");
    more.set(true); screen.frame(40);
    expect(boxOf(leaf(screen))[2]).toBe(440);
    screen.showDark(true); screen.frame(48);
    expect(color(screen.backdrop)).toBe("ff000000");
    expect(firstDifferenceNow(screen, app, parse(LEAF + css), 48)).toBe("");
  }, app);
});
