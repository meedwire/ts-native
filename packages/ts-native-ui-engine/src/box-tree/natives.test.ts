import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { onChangedWatchers, signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { nativeView } from "@meedwire/ts-native-ui/native";
import { reserveRegion } from "./memory";
import { settleNatives, type NativeLayer } from "./natives";
import { QUAD } from "./paint";
import { rasterize } from "./raster";
import { Screen } from "./screen";

// The components of the system that this test has: what was done to each, and where the layer has it.
const said: string[] = [];
const where = new Map<number, string>();
let made = 0;
const Dial = nativeView({
  create: (props: { label: string }) => { said.push("create " + props.label); return ++made; },
  update: (view, props) => { said.push(`update ${view} ${props.label}`); },
  destroy: (view) => { said.push("destroy " + view); },
});
const layer: NativeLayer = {
  add: (view) => { where.set(view, "added"); },
  place: (view, left, top, width, height) => { where.set(view, [left, top, width, height].join()); },
  hide: (view) => { where.set(view, "hidden"); },
  remove: (view) => { where.delete(view); },
  ask: () => {},
};

const quads = reserveRegion(4000 * QUAD), WIDE = 200, TALL = 300;
let clock = 1000;
function frame(screen: Screen): number {
  clock += 16;
  screen.frame(clock);
  const count = screen.paint(quads, 4000);
  settleNatives(screen.tree, layer, 0, 0);
  return count;
}
function open(app: () => UINode, css: string, run: (screen: Screen) => void): void {
  said.length = 0;
  where.clear();
  made = 0;
  const screen = new Screen(jsx(app, {}), parse(css), WIDE, TALL, 1);
  try { run(screen); } finally { screen.tree.unmount(); settleNatives(screen.tree, layer, 0, 0); }
}
// How much of the page there is over what is below it, 0 to 255.
function covers(screen: Screen, points: [number, number][]): number[] {
  const image = rasterize(quads, frame(screen), WIDE, TALL, { width: 1, height: 1, data: new Uint8Array(1) }, [255, 255, 255]);
  return points.map(([x, y]) => image[(y * WIDE + x) * 4 + 3]!);
}

test("a component of the system has the place its box has, and the page is open over it", () => {
  open(() => jsx("div", { children: [jsx("div", { className: "gap" }), jsx(Dial, { className: "dial", label: "a" })] }),
    "div{background:#fff} .gap{height:40px} .dial{margin-left:10px;width:100px;height:60px;border-radius:20px;border:2px solid #000}", (screen) => {
      expect(covers(screen, [[5, 70], [60, 70], [60, 41], [13, 43], [150, 70]])).toEqual([255, 0, 255, 255, 255]);
      expect([...where]).toEqual([[1, "12,42,100,60"]]);
      expect(said).toEqual(["create a", "update 1 a"]);
      expect([screen.nativeAt(60, 70), screen.nativeAt(5, 70)]).toEqual([true, false]);
    });
});

test("without a size it is as wide as its container", () => {
  open(() => jsx(Dial, { label: "a" }), "", (screen) => { frame(screen); expect(where.get(1)).toBe("0,0,200,150"); });
});

test("what the page has over it is seen and touched there", () => {
  const menu = signal(true);
  const App = (): UINode => jsx("div", { children: [jsx(Dial, { className: "dial", label: "a" }), menu.get() ? jsx("div", { className: "menu" }) : null] });
  open(App, ".dial{height:100px} .menu{position:absolute;left:20px;top:20px;width:50px;height:50px;background:#f00}", (screen) => {
    expect(covers(screen, [[30, 30], [100, 30]])).toEqual([255, 0]);
    expect([screen.nativeAt(30, 30), screen.nativeAt(100, 30)]).toEqual([false, true]);
    menu.set(false);
    expect(covers(screen, [[30, 30]])).toEqual([0]);
    expect(screen.nativeAt(30, 30)).toBe(true);
    // Its place in the page was written again, and it is still the same one.
    expect(said).toEqual(["create a", "update 1 a"]);
  });
});

test("it goes with what scrolls, is hidden out of view and cut by what clips it", () => {
  open(() => jsx("div", { id: "list", children: [jsx("div", { className: "gap" }), jsx(Dial, { className: "dial", label: "a" }), jsx("div", { className: "end" })] }),
    "#list{height:200px;overflow-y:scroll} .gap{height:150px} .dial{height:100px} .end{height:900px}", (screen) => {
      expect(covers(screen, [[50, 180], [50, 230]])).toEqual([0, 255]);
      expect(where.get(1)).toBe("0,150,200,100");
      screen.wheel(50, 50, 0, 30);
      frame(screen);
      expect(where.get(1)).toBe("0,120,200,100");
      screen.wheel(50, 50, 0, 500);
      frame(screen);
      expect(where.get(1)).toBe("hidden");
      screen.wheel(50, 50, 0, -530);
      frame(screen);
      expect(where.get(1)).toBe("0,150,200,100");
      expect(said).toEqual(["create a", "update 1 a"]);
    });
});

test("it is told of new props, lives as long as its element and is made when it is first seen", () => {
  const label = signal("a"), on = signal(true);
  const App = (): UINode => jsx("div", { children: [on.get() ? jsx(Dial, { className: "dial", label: label.get() }) : null, jsx("div", { className: "far" }), jsx(Dial, { className: "below", label: "z" })] });
  open(App, ".dial{height:50px} .far{height:900px} .below{height:50px}", (screen) => {
    frame(screen);
    label.set("b");
    frame(screen);
    expect(said).toEqual(["create a", "update 1 a", "update 1 b"]);
    on.set(false);
    frame(screen);
    expect(said.slice(3)).toEqual(["destroy 1"]);
    expect(where.size).toBe(0);
  });
});

test("the window may put the page away from its corner", () => {
  open(() => jsx(Dial, { className: "dial", label: "a" }), ".dial{height:50px}", (screen) => {
    screen.frame(clock);
    screen.paint(quads, 4000);
    settleNatives(screen.tree, layer, 7, 30);
    expect(where.get(1)).toBe("7,30,200,50");
    expect(mem.readF32(quads, 0)).toBe(0);
  });
});

// What an event does after an `await` runs at the start of a frame: the event asks for one though it changed nothing yet.
test("an event of a component that changes nothing yet asks for a frame", () => {
  const press: (() => void)[] = [];
  const Knob = nativeView({ create: (_props: { onTurn: () => void }, now) => { press.push(() => now().onTurn()); return 7; } });
  open((): UINode => jsx(Knob, { className: "dial", onTurn: () => {} }), ".dial{height:50px}", (screen) => {
    frame(screen);
    let asked = 0;
    onChangedWatchers(() => { asked += 1; });
    try { press[0]!(); } finally { onChangedWatchers(undefined); }
    expect(asked).toBe(1);
  });
});

test("an event of a component has the props of now, asks for a frame, and its object is given back at the end", () => {
  const press: (() => void)[] = [], given: string[] = [];
  const Knob = nativeView({
    create: (_props: { at: number; onTurn: (at: number) => void }, now) => {
      press.push(() => now().onTurn(now().at + 1));
      return { nativeReference: 7, nativeRelease: () => { given.push("released"); } };
    },
    destroy: () => { given.push("destroyed"); },
  });
  const at = signal(1), on = signal(true), App = (): UINode => jsx("div", { children: on.get() ? jsx(Knob, { className: "dial", at: at.get(), onTurn: (next: number) => at.set(next) }) : null });
  open(App, ".dial{height:50px}", (screen) => {
    frame(screen);
    let asked = 0;
    onChangedWatchers(() => { asked += 1; });
    try {
      press[0]!();
      press[0]!();
      expect([at.get(), asked > 0]).toEqual([2, true]);
      frame(screen);
      press[0]!();
      expect([at.get(), press.length]).toEqual([3, 1]);
    } finally { onChangedWatchers(undefined); }
    on.set(false);
    frame(screen);
    expect(given).toEqual(["destroyed", "released"]);
  });
});

test("without a size it takes the one of the line it is in, as an <iframe> does", () => {
  const App = (): UINode => jsx("div", { className: "row", children: [jsx(Dial, { className: "dial", label: "a" }), jsx("div", { className: "side" })] });
  for (const [css, place] of [
    [".row{display:flex;height:100vh} .dial{flex:1} .side{width:50px}", "0,0,150,300"],
    [".row{display:flex} .dial{flex:1} .side{width:50px;height:200px}", "0,0,150,200"],
    [".row{display:flex;flex-direction:column;height:100vh} .dial{flex:1} .side{height:50px}", "0,0,200,250"],
    [".row{display:flex;height:100vh;align-items:flex-start} .dial{flex:1} .side{width:50px}", "0,0,150,150"],
    [".row{display:grid;height:100vh;grid-template-columns:1fr 50px}", "0,0,150,300"],
  ] as const) open(App, css, (screen) => { frame(screen); expect(where.get(1), css).toBe(place); });
});
