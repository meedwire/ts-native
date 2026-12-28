// The way of a transform in numbers against the one the text gives, and the ends of what moves.
import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { anyBehind } from "./looks";
import { parse } from "@meedwire/ts-native-ui-css";
import { signal, type Signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { ntuiWebMotionInterpolate } from "../motion-values";
import { firstDifferenceNow } from "./as-new";
import { TRANSFORM, addTransform, followWay, freeLooks, keepLooksIn, newLooks, transformTable, transformWay } from "./looks";
import { reserveRegion } from "./memory";
import { groupCount, groupTable, matrixCount, Q_BITS, QUAD, S_ROUND, SPACE, spaceTable } from "./paint";
import { pictureSized } from "./pictures";
import { Screen } from "./screen";
import { N_W, PX, S_OPACITY, S_TRANSFORM, styleOf } from "./tables";
import { addressOf } from "./tree";

function matrixOf(write: () => number): number[] {
  const own = newLooks();
  keepLooksIn(own);
  const at = transformTable + write() * TRANSFORM, out: number[] = [];
  keepLooksIn(0);
  for (let i = 0; i < 10; i++) out.push(mem.readF32(at, i * 4));
  freeLooks(own);
  return out;
}

test("a transform on its way is the same from numbers and from the text", () => {
  const pairs = [
    ["translateX(-100%)", "translateX(0)"], ["translate(10px, 20%)", "translate(40px, -30%)"], ["translateY(1em)", "translateY(2em)"], ["none", "translateY(24px) scale(0.5) rotate(30deg)"], ["scale(0)", "none"],
    ["rotate(-10deg) translate(4px, 50%)", "rotate(1turn) translate(0, 10%)"], ["skew(10deg, 5deg) scaleX(2)", "skewX(-20deg) scaleX(1)"], ["translateX(-78%) translateX(-6px)", "translateX(-156%) translateX(-12px)"],
  ];
  for (const [from, to] of pairs) for (const origin of ["50% 50%", "left bottom", "10px 25%"]) {
    const way = transformWay(from!, to!, origin, 20);
    expect([from, way.known]).toEqual([from, true]);
    for (const part of [-0.2, 0, 0.25, 0.5, 0.9, 1, 1.1]) {
      const numbers = matrixOf(() => followWay(way, part)), text = matrixOf(() => addTransform(ntuiWebMotionInterpolate("transform", from!, to!, part, ""), origin, 20));
      for (let i = 0; i < 10; i++) if (Math.abs(numbers[i]! - text[i]!) > 0.02) throw new Error(`${from} -> ${to} em ${part}, ${origin}: ${numbers} != ${text}`);
    }
  }
});

test("lengths of different units go from one to the other, and functions that do not match go by the matrix", () => {
  const way = transformWay("translateX(10px)", "translateX(50%)", "0 0", 16), half = matrixOf(() => followWay(way, 0.5));
  expect([half[4], half[5]]).toEqual([5, 0.25]);
  expect(transformWay("rotate(10deg)", "scale(2)", "0 0", 16).known).toBe(false);
  expect(transformWay("translateX(1px)", "translateX(1px) scale(2)", "0 0", 16).known).toBe(false);
});

const quads = reserveRegion(400 * QUAD);
// A box of 100 x 100 with the class of a signal; `at` is how far it is moved, in px, and `seen` its opacity.
interface Box { to: (name: string) => void; after: (ms: number) => void; at: () => number; seen: () => number }
function box(css: string, first: string, run: (box: Box) => void): void {
  const name: Signal<string> = signal(first), App = (): UINode => jsx("div", { id: "box", className: name.get() });
  const screen = new Screen(jsx(App, {}), parse("#box{width:100px;height:100px} " + css), 300, 300, 1);
  let clock = 1000;
  const after = (ms: number): void => { clock += ms; if (screen.frame(clock)) screen.paint(quads, 400); };
  const style = (): number => styleOf(addressOf(screen.tree.places.find((place) => place.element?.id === "box")!.node));
  const at = (): number => { const t = transformTable + mem.readI32(style(), S_TRANSFORM) * TRANSFORM; return mem.readI32(style(), S_TRANSFORM) === 0 ? 0 : mem.readF32(t, 16) + mem.readF32(t, 20) * 100; };
  after(16);
  try { run({ to: (next) => name.set(next), after, at, seen: () => mem.readF32(style(), S_OPACITY) }); } finally { screen.tree.unmount(); }
}

test("a transition that is turned back leaves from where it is", () => {
  box("#box{transform:translateX(-100%);transition:transform 100ms linear} #box.on{transform:none}", "", (b) => {
    expect(b.at()).toBeCloseTo(-100);
    b.to("on"); b.after(16); b.after(40);
    expect(b.at()).toBeCloseTo(-60);
    b.to(""); b.after(16);
    expect(b.at()).toBeCloseTo(-60);
    b.after(20);
    expect(b.at()).toBeCloseTo(-80);
    b.after(40);
    expect(b.at()).toBeCloseTo(-100);
  });
});

test("a curve that goes back before it goes on is followed there", () => {
  box("#box{transform:translateX(0px);transition:transform 100ms cubic-bezier(.36,0,.66,-.56)} #box.on{transform:translateX(100px)}", "", (b) => {
    b.to("on"); b.after(16); b.after(50);
    expect(b.at()).toBeLessThan(-1);
    b.after(60);
    expect(b.at()).toBeCloseTo(100);
  });
});

test("an animation without its first or its last keyframe goes from and to what the element has", () => {
  box("#box{opacity:.8;transform:translateX(20px)} #box.out{animation:out 100ms linear both} @keyframes out{to{opacity:0;transform:translateX(120px)}}", "", (b) => {
    b.to("out"); b.after(16); b.after(50);
    expect([b.at(), b.seen()].map((v) => Math.round(v * 100))).toEqual([7000, 40]);
  });
  box("#box{transform:translateX(20px)} #box.in{animation:in 100ms linear both} @keyframes in{from{transform:translateX(120px)}}", "", (b) => {
    b.to("in"); b.after(16); b.after(50);
    expect(b.at()).toBeCloseTo(70);
    b.after(60);
    expect(b.at()).toBeCloseTo(20);
  });
  box("#box{color:rgb(0,0,0);left:0} #box.on{animation:go 100ms linear both} @keyframes go{50%{transform:translateX(50px)}}", "", (b) => {
    b.to("on"); b.after(16); b.after(25);
    expect(b.at()).toBeCloseTo(25);
    b.after(50);
    expect(b.at()).toBeCloseTo(25);
  });
});

test("an element whose class changes goes on moving while others come and go around it", () => {
  const last = signal(false);
  const App = (): UINode => jsx("div", { children: [
    jsx("div", { className: "row", children: [jsx("div", { className: "other" }), last.get() ? null : jsx("div", { className: "badge", children: jsx("div", {}) })] }),
    jsx("div", { className: "button", children: [jsx("div", { className: last.get() ? "back wide" : "back" }), last.get() ? jsx("div", { className: "label" }) : null] }),
  ] });
  const screen = new Screen(jsx(App, {}), parse(".button{width:200px;height:40px} .back{width:40px;height:40px;transition:width 100ms linear} .back.wide{width:200px}"), 300, 300, 1);
  const width = (): number => mem.readI32(addressOf(screen.tree.places.find((place) => String(place.element?.props.className).startsWith("back"))!.node), N_W) / PX;
  screen.frame(1000);
  last.set(true);
  screen.frame(1016);
  expect(width()).toBe(40);
  screen.frame(1066);
  expect(width()).toBe(120);
  screen.frame(1200);
  expect(width()).toBe(200);
  screen.tree.unmount();
});

test("many sizes on their way at once are all laid out at each instant", () => {
  for (const css of ["", ".page{position:fixed;top:0;left:0;right:0;bottom:0}", ".row{overflow:hidden}", ".page{position:fixed;top:0;left:0;right:0;bottom:0;display:flex;flex-direction:column} .row{display:flex;flex:0 0 auto} .box{position:absolute}"]) {
    const on = signal(false), rows = [0, 1, 2, 3, 4, 5];
    const App = (): UINode => jsx("div", { className: "page", children: rows.map((row) => jsx("div", { className: "row", children: jsx("div", { className: on.get() ? "box on" : "box" }) }, "row" + row)) });
    const screen = new Screen(jsx(App, {}), parse(".box{width:40px;height:20px;transition:width 100ms linear} .box.on{width:200px}" + css), 300, 300, 1);
    const widths = (): string => screen.tree.places.filter((place) => String(place.element?.props.className).startsWith("box")).map((place) => mem.readI32(addressOf(place.node), N_W) / PX).join();
    screen.frame(1000);
    on.set(true);
    screen.frame(1016);
    for (const [at, width] of [[1041, 80], [1066, 120], [1091, 160], [1200, 200]]) {
      screen.frame(at!);
      expect([css, at, widths()]).toEqual([css, at, rows.map(() => width!).join()]);
    }
    screen.tree.unmount();
  }
});

test("a width on its way to a part of what is around it is laid out at each instant", () => {
  for (const [from, to, half] of [["40px", "100%", 170], ["50%", "100%", 225], ["100%", "calc(50% + 10px)", 230]]) {
    const on = signal(false), App = (): UINode => jsx("div", { className: on.get() ? "box on" : "box" });
    const screen = new Screen(jsx(App, {}), parse(`.box{width:${from};height:20px;transition:width 100ms linear} .box.on{width:${to}}`), 300, 300, 1);
    const width = (): number => mem.readI32(addressOf(screen.tree.places.find((place) => String(place.element?.props.className).startsWith("box"))!.node), N_W) / PX;
    screen.frame(1000);
    on.set(true);
    screen.frame(1016);
    screen.frame(1036);
    screen.frame(1066);
    expect([from, Math.round(width())]).toEqual([from, half]);
    screen.tree.unmount();
  }
});

test("a class around components changes what it says of them, and writes none of them again", () => {
  for (const extra of ["", ".item:first-child{height:12px}", ".open .item:first-child{height:12px}"]) {
    const open = signal(false), text = signal("a");
    let runs = 0;
    const Item = (props: { name: string }): UINode => { runs += 1; return jsx("div", { className: "item", children: jsx("span", { className: "word", children: props.name + text.get() }) }); };
    const Side = (): UINode => { text.get(); return jsx("div", { className: "side", children: ["x", "y", "z"].map((name) => jsx(Item, { name }, name)) }); };
    const App = (): UINode => jsx("div", { className: open.get() ? "app open" : "app", children: jsx(Side, {}) });
    const css = ".app{color:#000} .open{color:#ff0000;font-size:20px} .side{width:100px;opacity:0;transition:opacity 100ms linear} .open .side{opacity:1;width:200px} .item{height:10px} .open .word{padding-left:7px}" + extra;
    const screen = new Screen(jsx(App, {}), parse(css), 300, 300, 1), compose = screen.tree.composer;
    let written = 0;
    const element = compose.element;
    compose.element = function (this: typeof compose, ...given: Parameters<typeof element>): boolean { written += 1; return element.apply(this, given); };
    screen.frame(1000);
    const before = runs;
    open.set(true);
    screen.frame(1016);
    // A rule that reads that class around a place looks at each of them again.
    if (extra.startsWith(".open")) expect(written).toBe(8); else expect([extra, runs, written]).toEqual([extra, before, 1]);
    const side = screen.tree.places.find((place) => place.element?.props.className === "side")!;
    screen.frame(1066);
    expect(mem.readF32(styleOf(addressOf(side.node)), S_OPACITY)).toBeCloseTo(0.5, 1);
    expect(mem.readI32(addressOf(side.node), N_W) / PX).toBe(200);
    screen.frame(1300);
    expect(firstDifferenceNow(screen, jsx(App, {}), parse(css), 1300)).toBe("");
    text.set("b");
    screen.frame(1400);
    expect(firstDifferenceNow(screen, jsx(App, {}), parse(css), 1400)).toBe("");
    screen.tree.unmount();
  }
});

test("what only slides is painted in place, without a matrix, and a group is as large as what is in it", () => {
  const on = signal(false);
  const App = (): UINode => jsx("div", { id: "box", className: on.get() ? "on" : "", children: [jsx("div", { id: "in" }, "in"), jsx("div", { id: "last" }, "last")] });
  const css = "#box{width:100px;height:60px;background:#fff;transition:all 100ms linear} #in{width:50%;height:20px;background:#f00} #last{position:absolute;left:9px;top:30px;width:20px;height:20px;background:#00f}";
  const lefts = (count: number): number[] => { const out: number[] = []; for (let i = 0; i < count; i++) out.push(mem.readF32(quads + i * QUAD, 0)); return out; };
  const run = (extra: string, check: (count: number) => void): void => {
    on.set(false);
    const screen = new Screen(jsx(App, {}), parse(css + extra), 300, 300, 1);
    screen.frame(1000); screen.paint(quads, 400);
    on.set(true);
    screen.frame(1016); screen.frame(1059);
    check(screen.paint(quads, 400));
    screen.tree.unmount();
  };
  run("#box{transform:translateX(-100%)} #box.on{transform:none}", (count) => { expect(matrixCount).toBe(1); expect(lefts(count)).toEqual([-57, -57, -48]); });
  run("#box{opacity:0;transform:scale(.5)} #box.on{opacity:1;transform:none}", () => {
    // Where any page had something behind its box, each context is gone through twice.
    expect([matrixCount, groupCount]).toEqual([anyBehind === 0 ? 2 : 3, 1]);
    const at = (i: number): number => mem.readF32(groupTable, 16 + i * 4);
    expect(at(0)).toBeGreaterThan(8); expect(at(1)).toBeGreaterThan(5); expect(at(2)).toBeLessThan(92); expect(at(3)).toBeLessThan(56);
  });
  // At rest between two pixels it stays there, as in Chrome.
  run("#box.on{transform:translateX(3.5px);transition:none}", () => expect(matrixCount).toBe(anyBehind === 0 ? 2 : 3));
  run("#box.on{transform:translateX(3px);transition:none}", (count) => { expect(matrixCount).toBe(1); expect(lefts(count)).toEqual([3, 3, 12]); });
});

test("only what is near a round corner is cut by it", () => {
  const row = (id: string, extra = ""): UINode => jsx("div", { id, className: "row" + extra, children: jsx("div", { className: "word", children: id }) });
  const App = (): UINode => jsx("div", { id: "box", children: jsx("div", { id: "roll", children: [row("a"), row("b"), row("c", " far"), row("d", " glow"), row("e", " up"), row("f")] }) });
  const css = "#box{width:200px;height:300px;border-radius:24px;overflow:hidden} #roll{height:300px;overflow-y:auto} .row{height:50px;background:#eee} .word{width:20px;height:30px;background:#00f}"
    + " .far{position:relative;left:-9px} .glow{box-shadow:0 0 9px #000} .up{transform:translateY(-200px)}";
  const screen = new Screen(jsx(App, {}), parse(css), 300, 300, 1);
  screen.frame(1000);
  const count = screen.paint(quads, 400), cut: number[] = [], free: number[] = [];
  for (let i = 0; i < count; i++) {
    const q = quads + i * QUAD, space = spaceTable + (mem.readI32(q, Q_BITS) >>> 16) * SPACE;
    if (mem.readF32(q, 8) !== 200 && mem.readF32(q, 8) !== 20) continue;
    (mem.readF32(space, S_ROUND + 8) > 0 ? cut : free).push(mem.readF32(q, 4));
  }
  screen.tree.unmount();
  // The first and the last row, the one that was moved over the first, and the shadow, which goes past its row.
  expect([...new Set(cut)].sort((a, b) => a - b)).toEqual([0, 150, 250]);
  expect([...new Set(free)].sort((a, b) => a - b)).toEqual([50, 100, 150]);
});

test("a picture that fades and slides has its style computed once, and not for each frame", () => {
  const App = (): UINode => jsx("div", { children: jsx("img", { id: "photo", src: "photo.png" }) });
  const screen = new Screen(jsx(App, {}), parse("img{height:100px;animation:in 300ms linear both} @keyframes in{from{opacity:0;transform:translateX(50px)} to{opacity:1;transform:translateX(0px)}}"), 300, 300, 1);
  const book = screen.tree.book, compute = book.styleAt.bind(book);
  let times = 0;
  book.styleAt = (kind, parent, matched, time, into) => { times += 1; compute(kind, parent, matched, time, into); };
  const seen: number[] = [];
  for (const now of [1000, 1075, 1150, 1225]) { screen.frame(now); seen.push(mem.readF32(styleOf(addressOf(screen.tree.places.find((p) => p.element?.id === "photo")!.node)), S_OPACITY)); }
  // The size of the file, that is known in the middle of it.
  const photo = screen.tree.places.find((p) => p.element?.id === "photo")!;
  pictureSized(photo.picture, 40, 20);
  screen.tree.pictureArrived(photo.picture);
  screen.frame(1240);
  const wide = mem.readI32(addressOf(photo.node), N_W) / PX;
  screen.tree.unmount();
  expect(seen).toEqual([0, 0.25, 0.5, 0.75]);
  expect(times).toBe(1);
  expect(wide).toBe(200);
});

test("what is not displayed does not move, and begins when it is", () => {
  const shows = signal(false);
  const App = (): UINode => jsx("div", { className: shows.get() ? "" : "off", children: jsx("div", { id: "turning", className: "turning" }) });
  const screen = new Screen(jsx(App, {}), parse(".off{display:none} .turning{width:10px;height:10px;animation:fade 200ms linear infinite} @keyframes fade{from{opacity:1} to{opacity:0}}"), 300, 300, 1);
  screen.frame(1000);
  expect(screen.wake).not.toBe(0);
  shows.set(true);
  screen.frame(5050);
  expect(screen.wake).toBe(0);
  screen.frame(5100);
  expect(mem.readF32(styleOf(addressOf(screen.tree.places.find((p) => p.element?.id === "turning")!.node)), S_OPACITY)).toBeCloseTo(0.75, 2);
  screen.tree.unmount();
});

// As Chrome does: in a layer of its own until it ends, and after that if the end stays.
test("what an animation fades or moves is over what is in no layer", () => {
  const ways = ["fade 100ms both", "fade 100ms", "slide 100ms both", "slide 100ms", "fade 100ms 100s", "tint 100ms both", "fade 100ms backwards"];
  const App = (): UINode => jsx("div", { children: ways.map((way) => jsx("div", { className: "row", children: [jsx("div", { className: "back" }), jsx("div", { className: "front", style: { animation: way } })] })) });
  const sheet = ".row{position:relative;height:20px} .back{position:absolute;top:0;left:0;width:20px;height:20px} .front{width:20px;height:20px}"
    + "@keyframes fade{from{opacity:0} to{opacity:1}} @keyframes slide{from{transform:translateX(9px)} to{transform:none}} @keyframes tint{from{color:red} to{color:blue}}";
  const screen = new Screen(jsx(App, {}), parse(sheet), 300, 300, 1);
  const over = (): string => ways.map((_, i) => screen.holderOf(screen.at(15, i * 20 + 10))?.element?.props.className === "front" ? "f" : "b").join("");
  for (const now of [1000, 1050]) screen.frame(now);
  expect(over()).toBe("fffffbf");
  for (const now of [1150, 1200]) screen.frame(now);
  expect(over()).toBe("fbfbfbb");
  screen.tree.unmount();
});

test("what is important of something else, a wait and a whole opacity do not take the style computed for each frame", () => {
  const ids = ["wide", "waiting", "whole", "important"];
  const App = (): UINode => jsx("div", { children: ids.map((id) => jsx("div", { id, className: "box" })) });
  const sheet = ".box{height:10px;animation:fade 400ms linear infinite} #wide{width:10px !important} #waiting{animation-delay:200ms} #whole{animation-name:whole} #important{opacity:0.3 !important}"
    + "@keyframes fade{from{opacity:0} to{opacity:1}} @keyframes whole{from{opacity:1} 50%{opacity:1} to{opacity:0}}";
  const screen = new Screen(jsx(App, {}), parse(sheet), 300, 300, 1), book = screen.tree.book, compute = book.styleAt.bind(book), times = [0, 0, 0, 0];
  book.styleAt = (kind, parent, matched, time, into) => { times[ids.indexOf(kind.node.id ?? "")]! += 1; compute(kind, parent, matched, time, into); };
  const shown = (id: string): number => mem.readF32(styleOf(addressOf(screen.tree.places.find((p) => p.element?.id === id)!.node)), S_OPACITY), waits: number[] = [];
  for (const now of [1000, 1050, 1100, 1150]) { screen.frame(now); waits.push(shown("waiting")); }
  expect(ids.map(shown)).toEqual([0.375, 1, 1, expect.closeTo(0.3, 5)]);
  for (const now of [1200, 1300]) screen.frame(now);
  expect(ids.map(shown)).toEqual([0.75, 0.25, 0.5, expect.closeTo(0.3, 5)]);
  screen.tree.unmount();
  expect(waits).toEqual([1, 1, 1, 1]);
  expect(times).toEqual([1, 2, 1, 6]);
});
