import { expect, test } from "bun:test";
import { parse } from "@meedwire/ts-native-ui-css";
import { signal, type UINode, type UIPointerInputEvent } from "@meedwire/ts-native-ui";
import { View } from "@meedwire/ts-native-ui-react-native";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { ntuiInputModelReset } from "../input/text-editing";
import { nodesWritten } from "./compose";
import { boxesArranged } from "./layout";
import { reserveRegion } from "./memory";
import { QUAD } from "./paint";
import { POINTER_CANCEL, POINTER_DOWN, POINTER_MOVE, POINTER_UP, Screen } from "./screen";

// What the answers of Chrome were measured for (documentation/reference/TS_NATIVE_UI_INPUT_FLOW.md, "Ponteiro").
const quads = reserveRegion(4000 * QUAD);
let clock = 1000;
function open(app: () => UINode, css: string, run: (screen: Screen) => void): void {
  const screen = new Screen(jsx(app, {}), parse(css), 300, 400, 1);
  frame(screen);
  try { run(screen); } finally { screen.setFocus(undefined, false); screen.tree.unmount(); ntuiInputModelReset(); }
}
function frame(screen: Screen): void { clock += 16; if (screen.frame(clock)) screen.paint(quads, 4000); }
function send(screen: Screen, what: number, x: number, y: number, id = 1, mouse = false): void { screen.pointer(what, id, x, y, clock, mouse); }
// A finger that goes from a point, in steps of 6 px, one per frame.
function swipe(screen: Screen, x: number, y: number, dx: number, dy: number): void {
  send(screen, POINTER_DOWN, x, y);
  const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 6);
  for (let i = 1; i <= steps; i++) { send(screen, POINTER_MOVE, x + dx * i / steps, y + dy * i / steps); frame(screen); }
  send(screen, POINTER_UP, x + dx, y + dy);
  frame(screen);
}
let said: string[] = [];
const say = (e: UIPointerInputEvent): void => { said.push(`${e.type} ${e.currentTarget.id} ${e.pointerType}${e.pointerId} b${e.button}/${e.buttons} p${e.isPrimary ? 1 : 0} ${e.clientX},${e.clientY}`); };
const all = { onPointerDown: say, onPointerMove: say, onPointerUp: say, onPointerCancel: say };
const names = (): string[] => said.map((line) => line.split(" ").slice(0, 2).join(" "));
const distinct = (): string[] => names().filter((name, i, list) => name !== list[i - 1]);
const css = "#map{height:100px} #list{height:100px;overflow:auto} #tall{height:600px} #page{height:900px}";
const map = (): UINode => jsx("div", { id: "out", children: [jsx("div", { id: "map", ...all }), jsx("div", { id: "page" })] });
const scrolled = (screen: Screen): number => screen.tree.places[0]!.y;

test("an element whose only prop is onPointerMove is found", () => {
  said = [];
  open(() => jsx("div", { id: "map", onPointerMove: say }), "#map{height:100px;touch-action:none}", (screen) => {
    swipe(screen, 10, 10, 12, 0);
    expect(names()).toEqual(["pointermove map", "pointermove map"]);
  });
});

test("a finger is captured by where it went down, and the scroll takes it away with pointercancel", () => {
  said = [];
  open(map, css, (screen) => {
    swipe(screen, 10, 90, 0, -60);
    expect(said).toEqual(["pointerdown map touch2 b0/1 p1 10,90", "pointermove map touch2 b-1/1 p1 10,84", "pointercancel map touch2 b0/0 p1 0,0"]);
    expect(scrolled(screen)).toBeGreaterThan(0);
  });
});

test("as Chrome, a pan that is allowed cancels even when nothing can scroll that way", () => {
  said = [];
  open(map, css, (screen) => {
    swipe(screen, 10, 50, 60, 0);
    expect(distinct()).toEqual(["pointerdown map", "pointermove map", "pointercancel map"]);
  });
});

test("touch-action: what it does not allow does not scroll, and the moves go on until the finger lifts", () => {
  const cases: [string, number, number, boolean][] = [
    ["none", 0, -60, false], ["pan-y", 60, 0, false], ["pan-y", 0, -60, true], ["pan-x", 0, -60, false], ["pan-x", 60, 0, true],
    ["manipulation", 0, -60, true], ["auto", 0, -60, true], ["pan-x pan-y", 0, -60, true], ["pinch-zoom", 0, -60, false], ["banana", 0, -60, true],
  ];
  for (const [value, dx, dy, cancels] of cases) {
    said = [];
    open(map, `${css} #map{touch-action:${value}}`, (screen) => {
      swipe(screen, 100, 90, dx, dy);
      expect([value, dx, names().includes("pointercancel map"), names().at(-1)]).toEqual([value, dx, cancels, cancels ? "pointercancel map" : "pointerup map"]);
      expect([value, dx, scrolled(screen) > 0]).toEqual([value, dx, cancels && dy !== 0]);
    });
  }
});

test("touch-action of the ones around counts up to the nearest box that scrolls", () => {
  const app = (): UINode => jsx("div", { id: "out", children: [jsx("div", { id: "list", children: [jsx("div", { id: "map", ...all, children: jsx("span", { id: "word", children: "x" }) }), jsx("div", { id: "tall" })] }), jsx("div", { id: "page" })] });
  const list = (screen: Screen): number => screen.tree.places.find((p) => p.element?.id === "list")!.y;
  const cases: [string, boolean][] = [["#out{touch-action:none}", true], ["#list{touch-action:none}", false], ["#map{touch-action:none}", false], ["#word{touch-action:none}", true]];
  for (const [rule, moves] of cases) {
    said = [];
    open(app, `${css} ${rule}`, (screen) => {
      swipe(screen, 5, 5 + 60, 0, -60);
      expect([rule, list(screen) > 0]).toEqual([rule, moves]);
    });
  }
});

test("a mouse is not captured: the events go to what is under it, with no button too", () => {
  said = [];
  const app = (): UINode => jsx("div", { id: "out", onPointerMove: say, onPointerUp: say, children: [jsx("div", { id: "map", ...all }), jsx("div", { id: "page" })] });
  open(app, css, (screen) => {
    send(screen, POINTER_MOVE, 10, 50, 0, true);
    frame(screen);
    send(screen, POINTER_DOWN, 10, 50, 0, true);
    send(screen, POINTER_MOVE, 10, 150, 0, true);
    frame(screen);
    send(screen, POINTER_UP, 10, 150, 0, true);
    expect(said).toEqual([
      "pointermove map mouse1 b-1/0 p1 10,50", "pointermove out mouse1 b-1/0 p1 10,50", "pointerdown map mouse1 b0/1 p1 10,50",
      "pointermove out mouse1 b-1/1 p1 10,150", "pointerup out mouse1 b0/0 p1 10,150",
    ]);
  });
});

test("setPointerCapture keeps the mouse, and the click goes to who has it", () => {
  said = [];
  let clicks = 0;
  const app = (): UINode => jsx("div", { id: "out", children: [jsx("div", { id: "map", ...all, onClick: () => { clicks += 1; }, onPointerDown: (e: UIPointerInputEvent) => { say(e); e.setPointerCapture(e.pointerId); } }), jsx("div", { id: "page" })] });
  open(app, css, (screen) => {
    send(screen, POINTER_DOWN, 10, 50, 0, true);
    send(screen, POINTER_MOVE, 10, 150, 0, true);
    send(screen, POINTER_UP, 10, 150, 0, true);
    expect(names()).toEqual(["pointerdown map", "pointermove map", "pointerup map"]);
    expect(clicks).toBe(1);
  });
});

test("releasePointerCapture gives a finger back to what is under it", () => {
  said = [];
  const app = (): UINode => jsx("div", { id: "out", onPointerUp: say, children: [jsx("div", { id: "map", ...all, onPointerDown: (e: UIPointerInputEvent) => e.releasePointerCapture(e.pointerId) }), jsx("div", { id: "page" })] });
  open(app, `${css} #out{touch-action:none}`, (screen) => {
    swipe(screen, 10, 50, 0, 100);
    expect(distinct()).toEqual(["pointermove map", "pointerup out"]);
  });
});

test("events bubble until stopPropagation, and a click stays as it was", () => {
  said = [];
  let clicks = 0;
  const app = (): UINode => jsx("div", { id: "out", onPointerDown: say, onPointerUp: say, onClick: () => { clicks += 1; }, children: [
    jsx("div", { id: "map", onPointerDown: say, onPointerUp: (e: UIPointerInputEvent) => { say(e); e.stopPropagation(); } }),
  ] });
  open(app, css, (screen) => {
    send(screen, POINTER_DOWN, 10, 50);
    send(screen, POINTER_UP, 10, 50);
    expect(names()).toEqual(["pointerdown map", "pointerdown out", "pointerup map"]);
    expect(clicks).toBe(1);
  });
});

test("each finger has its number, only the first one down is primary, and a scroll cancels them all", () => {
  said = [];
  open(map, `${css} #map{touch-action:none}`, (screen) => {
    send(screen, POINTER_DOWN, 10, 50, 0);
    send(screen, POINTER_DOWN, 20, 50, 1);
    send(screen, POINTER_UP, 10, 50, 0);
    send(screen, POINTER_DOWN, 30, 50, 0);
    send(screen, POINTER_UP, 30, 50, 0);
    send(screen, POINTER_UP, 20, 50, 1);
    send(screen, POINTER_DOWN, 40, 50, 0);
    send(screen, POINTER_CANCEL, 40, 50, 0);
    expect(said.map((line) => line.split(" ").filter((_, i) => i !== 3).slice(0, 4).join(" "))).toEqual([
      "pointerdown map touch2 p1", "pointerdown map touch3 p0", "pointerup map touch2 p1", "pointerdown map touch4 p0", "pointerup map touch4 p0",
      "pointerup map touch3 p0", "pointerdown map touch5 p1", "pointercancel map touch5 p1",
    ]);
  });
  said = [];
  open(map, css, (screen) => {
    send(screen, POINTER_DOWN, 10, 150, 0);
    send(screen, POINTER_DOWN, 20, 50, 1);
    send(screen, POINTER_MOVE, 10, 100, 0);
    frame(screen);
    send(screen, POINTER_MOVE, 30, 50, 1);
    send(screen, POINTER_UP, 30, 50, 1);
    expect(names()).toEqual(["pointerdown map", "pointercancel map"]);
  });
});

test("the moves of one frame are one, with the last position, and it comes before the pointerup", () => {
  said = [];
  open(map, `${css} #map{touch-action:none}`, (screen) => {
    send(screen, POINTER_DOWN, 10, 50);
    for (let x = 11; x <= 15; x++) send(screen, POINTER_MOVE, x, 50);
    expect(screen.wake).toBe(0);
    frame(screen);
    send(screen, POINTER_MOVE, 16, 50);
    send(screen, POINTER_MOVE, 17, 50);
    send(screen, POINTER_UP, 17, 50);
    expect(said.map((line) => line.split(" ").at(-1))).toEqual(["10,50", "15,50", "17,50", "17,50"]);
  });
});

test("preventDefault on pointerdown keeps the focus and the selection away from a field, and the click stays", () => {
  for (const mouse of [true, false]) {
    let clicks = 0;
    open(() => jsx("div", { onPointerDown: (e: UIPointerInputEvent) => e.preventDefault(), onClick: () => { clicks += 1; }, children: jsx("input", { id: "in", value: "hello world" }) }), "input{display:block;width:200px;height:30px}", (screen) => {
      send(screen, POINTER_DOWN, 5, 15, 1, mouse);
      if (mouse) send(screen, POINTER_MOVE, 80, 15, 1, mouse);
      send(screen, POINTER_UP, mouse ? 80 : 5, 15, 1, mouse);
      expect([mouse, screen.focus, clicks]).toEqual([mouse, undefined, 1]);
    });
  }
});

test("what the handler changes is on the next frame, and the element keeps getting the moves after it is written again", () => {
  const at = signal(0);
  const app = (): UINode => jsx("div", { children: [
    jsx(() => at.get() > 0 ? jsx("div", { id: "bar" }) : null, {}),
    jsx("div", { id: "map", onPointerDown: () => at.set(1), onPointerMove: (e: UIPointerInputEvent) => at.set(e.clientX) }),
  ] });
  open(app, "#bar{height:5px} #map{height:100px;touch-action:none}", (screen) => {
    send(screen, POINTER_DOWN, 10, 50);
    send(screen, POINTER_MOVE, 30, 50);
    frame(screen);
    expect(at.get()).toBe(30);
  });
});

test("touch-action is read before the app hears the pointerdown: a handle that hides its row still keeps the page", () => {
  const held = signal(false);
  const app = (): UINode => jsx("div", { children: [
    jsx("div", { id: "row", style: { display: held.get() ? "none" : "block" }, children: jsx("div", { id: "map", onPointerDown: () => held.set(true) }) }),
    jsx("div", { id: "page" }),
  ] });
  open(app, `${css} #map{touch-action:none}`, (screen) => {
    swipe(screen, 10, 90, 0, -60);
    expect(held.get()).toBe(true);
    expect(scrolled(screen)).toBe(0);
  });
});

test("touch-action that a class gives after the page is open counts in the next touch", () => {
  const still = signal(false);
  open(() => jsx("div", { children: [jsx("div", { id: "map", className: still.get() ? "still" : "", ...all }), jsx("div", { id: "page" })] }), `${css} .still{touch-action:none}`, (screen) => {
    for (const on of [true, false]) {
      still.set(on);
      frame(screen);
      said = [];
      swipe(screen, 10, 90, 0, -60);
      expect([on, names().includes("pointercancel map")]).toEqual([on, !on]);
    }
  });
});

test("a page without onPointer* keeps no finger, and a tap and a scroll write and arrange nothing", () => {
  open(() => jsx("div", { id: "page", onClick: () => {} }), css, (screen) => {
    const written = nodesWritten, arranged = boxesArranged;
    send(screen, POINTER_DOWN, 10, 50);
    send(screen, POINTER_UP, 10, 50);
    frame(screen);
    swipe(screen, 10, 250, 0, -60);
    expect([screen.tree.hears, screen.pointers.contacts.length, scrolled(screen) > 0]).toEqual([false, 0, true]);
    expect([nodesWritten - written, boxesArranged - arranged]).toEqual([0, 0]);
  });
});

test("touch-action is of its element: the ones that come after it scroll", () => {
  const app = (): UINode => jsx("div", { id: "out", children: [jsx("div", { id: "map", ...all }), jsx("div", { id: "after" }), jsx("div", { id: "page" })] });
  open(app, "#map{height:100px;touch-action:none} #after{height:100px;outline:1px solid red} #page{height:900px}", (screen) => {
    send(screen, POINTER_DOWN, 10, 150);
    expect(screen.blocked).toBe(0);
    send(screen, POINTER_UP, 10, 150);
    swipe(screen, 10, 180, 0, -60);
    expect(scrolled(screen)).toBeGreaterThan(0);
  });
});

test("a finger scrolls a page where nobody listens", () => {
  open(() => jsx("div", { children: [jsx("div", { id: "map" }), jsx("div", { id: "page" })] }), css, (screen) => {
    swipe(screen, 10, 90, 0, -60);
    expect(scrolled(screen)).toBeGreaterThan(0);
  });
});

test("the View of React Native hears the pointer", () => {
  const heard: string[] = [];
  const hear = (event: { type: string }): void => { heard.push(event.type); };
  open(() => View({ nativeID: "map", onPointerDown: hear, onPointerMove: hear, onPointerUp: hear, onPointerCancel: hear }), css + " #map { height: 100px; touch-action: none; }", (screen) => {
    swipe(screen, 10, 50, 0, -30);
    expect([heard[0], heard[1], heard[heard.length - 1]]).toEqual(["pointerdown", "pointermove", "pointerup"]);
  });
});
