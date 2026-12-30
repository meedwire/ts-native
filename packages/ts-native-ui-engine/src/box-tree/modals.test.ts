import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { onKey, signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { ntuiInputGetValue, ntuiInputModelReset } from "../input/text-editing";
import { nodeEnd } from "./compose";
import { reserveRegion } from "./memory";
import { nodesWalked, QUAD } from "./paint";
import { KEY_ENTER, KEY_ESCAPE, KEY_TAB, MOD_SHIFT, POINTER_DOWN, POINTER_MOVE, POINTER_UP, Screen } from "./screen";
import { rasterize } from "./raster";
import { N_H, N_W, N_X, N_Y, PX } from "./tables";
import { addressOf } from "./tree";

const quads = reserveRegion(4000 * QUAD), none = { width: 1, height: 1, data: new Uint8Array(1) };
let clock = 1000;
function frame(screen: Screen, after = 16): boolean { clock += after; const drew = screen.frame(clock); if (drew) screen.paint(quads, 4000); return drew; }
function open(app: () => UINode, css: string, run: (screen: Screen) => void): void {
  const screen = new Screen(jsx(app, {}), parse(css), 300, 400, 1);
  frame(screen);
  try { run(screen); } finally { screen.tree.unmount(); ntuiInputModelReset(); }
}
function tap(screen: Screen, x: number, y: number, mouse = false): void {
  screen.pointer(POINTER_DOWN, 1, x, y, clock, mouse);
  screen.pointer(POINTER_UP, 1, x, y, clock + 20, mouse);
  frame(screen, 300);
}
function colorAt(screen: Screen, x: number, y: number): number[] {
  const pixels = rasterize(quads, screen.paint(quads, 4000), 300, 400, none, [255, 255, 255]), at = (y * 300 + x) * 4;
  return [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
}
const CSS = `#page{position:relative;height:400px;background:#fff} #list{height:400px;overflow-y:auto} .row{height:50px;background:#0f0} button{height:50px}
  #holder{position:absolute;left:0;top:0;width:100px;height:50px;overflow:hidden;opacity:0.5;transform:translateX(50px);z-index:1} #over{position:absolute;inset:0;z-index:9;background:#00f}
  dialog{width:100px;height:100px;padding:0;border:0;background:#f00} .out{animation:out 100ms linear both} @keyframes out{from{opacity:1}to{opacity:0}}`;

test("a modal is over everything, in the middle of the window, whatever its parents cut, move or fade", () => {
  open(() => jsx("div", { id: "page", children: [
    jsx("div", { id: "holder", children: jsx("dialog", { open: true, modal: true, children: "hi" }) }), jsx("div", { id: "over" }),
  ] }), CSS, (screen) => {
    expect(colorAt(screen, 105, 155)).toEqual([255, 0, 0]);
    expect(colorAt(screen, 195, 245)).toEqual([255, 0, 0]);
    // What is behind it is a tenth darker, as in Chrome.
    expect(colorAt(screen, 90, 200)).toEqual([0, 0, 229]);
    expect(colorAt(screen, 5, 5)).toEqual([0, 0, 229]);
  });
});

test("without a sheet it is the one of Chrome: as big as what is in it, and never up to the edge", () => {
  const app = (w: string, h: string) => (): UINode => jsx("div", { id: "page", children: jsx("dialog", { open: true, modal: true, children: jsx("div", { style: { width: w, height: h } }) }) });
  const box = (screen: Screen): number[] => { const n = addressOf(screen.tree.tops[0]!.place.node); return [N_X, N_Y, N_W, N_H].map((at) => mem.readI32(n, at) / PX); };
  open(app("100px", "20px"), "#page{height:400px}", (screen) => expect(box(screen)).toEqual([81, 171, 138, 58]));
  open(app("1000px", "1000px"), "#page{height:400px}", (screen) => expect(box(screen)).toEqual([0, 0, 300, 400]));
});

test("::backdrop is the page's to style, and a dialog that is not modal has none", () => {
  const app = (modal: boolean) => (): UINode => jsx("div", { id: "page", children: jsx("dialog", { open: true, modal, children: "hi" }) });
  open(app(true), CSS + "dialog::backdrop{background:#000}", (screen) => { expect([colorAt(screen, 5, 5), colorAt(screen, 150, 230)]).toEqual([[0, 0, 0], [255, 0, 0]]); });
  open(app(false), CSS + "dialog::backdrop{background:#000}", (screen) => { expect(colorAt(screen, 5, 350)).toEqual([255, 255, 255]); });
});

test("a modal that the sheet puts in the flow is out of it all the same", () => {
  open(() => jsx("div", { id: "page", children: [jsx("dialog", { open: true, modal: true, children: "hi" }), jsx("div", { className: "row" })] }), CSS + "dialog{position:relative}", (screen) => {
    expect(colorAt(screen, 250, 10)[1]).toBeGreaterThan(200);
  });
});

test("what is behind a modal gets no touch, no mouse and no wheel, and the tap beside it is of the dialog", () => {
  const shown = signal(false), said: string[] = [];
  const rows = Array.from({ length: 30 }, (_, i) => jsx("div", { className: "row", key: String(i), onClick: () => said.push("row " + i), children: "r" }));
  const Dialog = (): UINode => shown.get() ? jsx("dialog", { open: true, modal: true, onClick: () => said.push("dialog"), children: jsx("button", { onClick: () => said.push("ok"), children: "ok" }) }) : "";
  open(() => jsx("div", { id: "page", children: [jsx("div", { id: "list", children: rows }), jsx(Dialog, {})] }), CSS + ".row:hover{background:#ff0}", (screen) => {
    screen.pointer(POINTER_MOVE, 9, 10, 60, clock, true);
    frame(screen);
    expect(colorAt(screen, 10, 60)).toEqual([255, 255, 0]);
    tap(screen, 10, 10);
    shown.set(true);
    frame(screen);
    // The mouse that did not move is no longer on the row.
    expect(colorAt(screen, 10, 60)).toEqual([0, 229, 0]);
    tap(screen, 10, 10);
    tap(screen, 110, 160);
    expect(said).toEqual(["row 0", "dialog", "ok"]);
    const list = screen.tree.places.find((place) => place.element?.id === "list")!;
    screen.wheel(10, 10, 0, 100);
    screen.wheel(150, 200, 0, 100);
    screen.pointer(POINTER_DOWN, 1, 10, 300, clock, false);
    for (let i = 1; i < 6; i++) { frame(screen); screen.pointer(POINTER_MOVE, 1, 10, 300 - i * 30, clock, false); }
    screen.pointer(POINTER_UP, 1, 10, 150, clock, false);
    frame(screen);
    expect(list.y).toBe(0);
    shown.set(false);
    frame(screen);
    screen.wheel(10, 10, 0, 100);
    expect(list.y).toBe(100 * PX);
  });
});

test("a finger that scrolls the page lets go of it when a modal opens", () => {
  const shown = signal(false), Dialog = (): UINode => shown.get() ? jsx("dialog", { open: true, modal: true, children: "hi" }) : "";
  open(() => jsx("div", { id: "page", children: [jsx("div", { id: "list", children: jsx("div", { style: { height: "2000px" } }) }), jsx(Dialog, {})] }), CSS, (screen) => {
    screen.pointer(POINTER_DOWN, 1, 10, 300, clock, false);
    screen.pointer(POINTER_MOVE, 1, 10, 250, clock, false);
    frame(screen);
    shown.set(true);
    frame(screen);
    const list = screen.tree.places.find((place) => place.element?.id === "list")!, at = list.y;
    screen.pointer(POINTER_MOVE, 1, 10, 100, clock, false);
    frame(screen);
    expect(list.y).toBe(at);
  });
});

test("Escape, the back of the system and a tap beside it ask the modal to close, as `closedBy` says", () => {
  const shown = signal(true), by = signal<"any" | "closerequest" | "none">("closerequest"), said: string[] = [];
  const Dialog = (): UINode => shown.get() ? jsx("dialog", { open: true, modal: true, closedBy: by.get(), onClose: () => { said.push("close"); shown.set(false); }, children: "hi" }) : "";
  open(() => jsx("div", { id: "page", children: jsx(Dialog, {}) }), CSS, (screen) => {
    tap(screen, 10, 10);
    expect([said.length, screen.key(KEY_ESCAPE, 0), said.length, screen.key(KEY_ESCAPE, 0), screen.closeModal()]).toEqual([0, true, 1, false, false]);
    shown.set(true);
    frame(screen);
    expect([screen.closeModal(), said.length, screen.closeModal()]).toEqual([true, 2, false]);
    by.set("any");
    shown.set(true);
    frame(screen);
    tap(screen, 150, 200);
    expect(said.length).toBe(2);
    // It began on the dialog: whoever chose a text and let go outside does not lose it.
    screen.pointer(POINTER_DOWN, 1, 150, 200, clock, true);
    screen.pointer(POINTER_UP, 1, 10, 10, clock, true);
    expect(said.length).toBe(2);
    tap(screen, 10, 10);
    expect([said.length, shown.get()]).toEqual([3, false]);
    // Nobody closes it, and the back does not go to the page behind either.
    by.set("none");
    shown.set(true);
    frame(screen);
    tap(screen, 10, 10);
    expect([screen.key(KEY_ESCAPE, 0), screen.closeModal(), said.length]).toEqual([true, true, 3]);
  });
});

test("`onToggle` says once that a modal opened and once that it closed, however many times the page is written", () => {
  const shown = signal(false), n = signal(0), said: string[] = [];
  const Dialog = (): UINode => jsx("dialog", { open: shown.get(), modal: true, onToggle: (event) => said.push(event.open ? "opened" : "closed"), children: String(n.get()) });
  const Gone = (): UINode => shown.get() ? jsx("dialog", { open: true, modal: true, leaveClassName: "out", onToggle: (event) => said.push(event.open ? "in" : "out"), children: String(n.get()) }) : "";
  open(() => jsx("div", { id: "page", children: [jsx(Dialog, {}), jsx(Gone, {})] }), CSS, (screen) => {
    shown.set(true);
    frame(screen);
    n.set(1);
    frame(screen);
    expect(said).toEqual(["opened", "in"]);
    shown.set(false);
    frame(screen);
    frame(screen, 300);
    expect(said.sort()).toEqual(["closed", "in", "opened", "out"]);
  });
});

test("a key the app hears first is not of the modal", () => {
  let closed = 0;
  open(() => jsx("div", { id: "page", children: jsx("dialog", { open: true, modal: true, onClose: () => { closed += 1; }, children: "hi" }) }), CSS, (screen) => {
    const end = onKey((press) => press.key === "Escape");
    screen.key(KEY_ESCAPE, 0);
    end();
    expect(closed).toBe(0);
    screen.key(KEY_ESCAPE, 0);
    expect(closed).toBe(1);
  });
});

test("the focus goes into the modal, stays in it, and comes back", () => {
  const shown = signal(false), said: string[] = [];
  const Dialog = (): UINode => shown.get() ? jsx("dialog", { open: true, modal: true, children: [jsx("input", { id: "a" }), jsx("input", { id: "b" })] }) : "";
  open(() => jsx("div", { id: "page", children: [jsx("input", { id: "behind", onBlur: () => said.push("blur"), onFocus: () => said.push("focus"), onSubmit: () => said.push("submit") }), jsx("input", { id: "other" }), jsx(Dialog, {})] }), CSS, (screen) => {
    const on = (): string => screen.focus?.element?.id ?? "";
    tap(screen, 5, 5);
    expect(on()).toBe("behind");
    shown.set(true);
    frame(screen);
    // Nothing asked for the focus: no keyboard comes up by itself.
    expect([on(), said]).toEqual(["", ["focus", "blur"]]);
    screen.insert("x");
    screen.key(KEY_ENTER, 0);
    expect([ntuiInputGetValue("#behind"), said.length]).toEqual(["", 2]);
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) { screen.key(KEY_TAB, 0); seen.push(on()); }
    screen.key(KEY_TAB, MOD_SHIFT);
    seen.push(on());
    expect(seen).toEqual(["a", "b", "a", "b"]);
    shown.set(false);
    frame(screen);
    expect([on(), said]).toEqual(["behind", ["focus", "blur", "focus"]]);
  });
});

test("of two modals the last one that opened answers, and the one before it goes on after", () => {
  const first = signal(true), second = signal(false), said: string[] = [];
  // The second one comes before the first one in the page.
  const One = (props: { on: () => boolean; name: string; shut: () => void }): UINode => props.on() ? jsx("dialog", { className: props.name, open: true, modal: true, onClose: props.shut, onClick: () => said.push(props.name), children: "hi" }) : "";
  open(() => jsx("div", { id: "page", children: [
    jsx(One, { name: "b", on: () => second.get(), shut: () => second.set(false) }), jsx(One, { name: "a", on: () => first.get(), shut: () => first.set(false) }),
  ] }), CSS + ".b{background:#0ff}", (screen) => {
    second.set(true);
    frame(screen);
    expect(colorAt(screen, 150, 230)).toEqual([0, 255, 255]);
    tap(screen, 150, 200);
    screen.closeModal();
    frame(screen);
    expect(colorAt(screen, 150, 230)).toEqual([255, 0, 0]);
    tap(screen, 150, 200);
    screen.closeModal();
    expect([said, first.get(), screen.closeModal()]).toEqual([["b", "a"], false, false]);
  });
});

test("the focus comes back to the page when the modal under the last one closes first", () => {
  const first = signal(false), second = signal(false);
  const One = (props: { on: () => boolean; id: string }): UINode => props.on() ? jsx("dialog", { open: true, modal: true, children: jsx("input", { id: props.id, autoFocus: true }) }) : "";
  open(() => jsx("div", { id: "page", children: [jsx("input", { id: "behind" }), jsx(One, { id: "a", on: () => first.get() }), jsx(One, { id: "b", on: () => second.get() })] }), CSS, (screen) => {
    const seen: string[] = [], step = (turn: () => void): void => { turn(); frame(screen); seen.push(screen.focus?.element?.id ?? ""); };
    step(() => tap(screen, 5, 5));
    step(() => first.set(true));
    step(() => second.set(true));
    step(() => first.set(false));
    step(() => second.set(false));
    expect(seen).toEqual(["behind", "a", "b", "b", "behind"]);
  });
});

test("the last one opened answers, also when it comes first in the page and both were always there", () => {
  const first = signal(false), second = signal(false);
  const Two = (props: { on: () => boolean; id: string }): UINode => jsx("dialog", { id: props.id, open: props.on(), modal: true, children: "x" });
  open(() => jsx("div", { id: "page", children: [jsx(Two, { id: "a", on: () => first.get() }), jsx(Two, { id: "b", on: () => second.get() })] }), CSS, (screen) => {
    const top = (): string => screen.modals.top?.element?.id ?? "", seen: string[] = [], step = (turn: () => void): void => { turn(); frame(screen); seen.push(top()); };
    step(() => second.set(true));
    step(() => first.set(true));
    step(() => first.set(false));
    step(() => first.set(true));
    step(() => second.set(false));
    expect(seen).toEqual(["b", "a", "b", "a", "a"]);
  });
});

test("a modal that goes away between two touches, with no frame in between, is not asked to close", () => {
  for (const how of ["press", "outside"]) {
    const shown = signal(true), seen: string[] = [];
    const Sheet = (): UINode => shown.get() ? jsx("dialog", { open: true, modal: true, closedBy: "any", onClose: () => { seen.push("close"); }, onPointerDown: () => { if (how === "press") shown.set(false); }, children: "x" }) : "";
    open(() => jsx("div", { id: "page", children: jsx(Sheet, {}) }), CSS, (screen) => {
      screen.pointer(POINTER_DOWN, 1, 150, 200, clock, false);
      if (how === "outside") shown.set(false);
      screen.pointer(POINTER_MOVE, 1, 152, 203, clock + 5, false);
      screen.pointer(POINTER_UP, 1, 5, 5, clock + 10, false);
      screen.key(KEY_TAB, 0);
      expect(screen.closeModal()).toBe(false);
      frame(screen);
      tap(screen, 5, 5);
      expect([how, ...seen]).toEqual([how]);
      expect(screen.tree.tops.length).toBe(0);
    });
  }
});

test("the focus comes back too when the modal closes and stays in the page", () => {
  const on = signal(false);
  const Box = (): UINode => jsx("dialog", { open: on.get(), modal: true, children: jsx("input", { id: "inside", autoFocus: true }) });
  open(() => jsx("div", { id: "page", children: [jsx("input", { id: "behind" }), jsx(Box, {})] }), CSS, (screen) => {
    const seen: string[] = [], step = (turn: () => void): void => { turn(); frame(screen); seen.push(screen.focus?.element?.id ?? ""); };
    step(() => tap(screen, 5, 5));
    for (let i = 0; i < 2; i++) { step(() => on.set(true)); step(() => on.set(false)); }
    expect(seen).toEqual(["behind", "inside", "behind", "inside", "behind"]);
  });
});

test("`autoFocus` holds for a button too, and only for the one that says it", () => {
  const on = signal(false), pressed: string[] = [];
  const Box = (): UINode => jsx("dialog", { open: on.get(), modal: true, children: [jsx("button", { id: "no", children: "x" }), jsx("button", { id: "yes", autoFocus: true, onClick: () => { pressed.push("yes"); }, children: "x" })] });
  open(() => jsx("div", { id: "page", children: jsx(Box, {}) }), CSS, (screen) => {
    on.set(true);
    frame(screen);
    screen.key(KEY_ENTER, 0);
    expect([screen.focus?.element?.id, ...pressed]).toEqual(["yes", "yes"]);
  });
});

test("a modal on its way out is still seen, asks nothing more and blocks nothing", () => {
  const shown = signal(true), said: string[] = [];
  const Dialog = (): UINode => shown.get() ? jsx("dialog", { open: true, modal: true, leaveClassName: "out", onClose: () => { said.push("close"); shown.set(false); }, children: "hi" }) : "";
  open(() => jsx("div", { id: "page", children: [jsx("div", { id: "holder", children: jsx(Dialog, {}) }), jsx("button", { id: "under", style: { position: "absolute", top: "150px", left: "100px", width: "100px" }, onClick: () => said.push("under"), children: "u" })] }), CSS, (screen) => {
    screen.closeModal();
    frame(screen);
    frame(screen, 50);
    const [red, green] = colorAt(screen, 150, 240);
    expect([red, green! > 90 && green! < 170]).toEqual([242, true]);
    expect(screen.closeModal()).toBe(false);
    screen.pointer(POINTER_DOWN, 1, 150, 160, clock, false);
    screen.pointer(POINTER_UP, 1, 150, 160, clock, false);
    expect(said).toEqual(["close", "under"]);
    frame(screen, 200);
    frame(screen);
    expect(colorAt(screen, 150, 240)).toEqual([255, 255, 255]);
  });
});

test("what is behind a modal leaves with it when the sheet says how", () => {
  const shown = signal(true), Dialog = (): UINode => shown.get() ? jsx("dialog", { open: true, modal: true, leaveClassName: "out", children: "hi" }) : "";
  open(() => jsx("div", { id: "page", children: jsx(Dialog, {}) }), CSS + "dialog::backdrop{background:#000} .out::backdrop{animation:out 100ms linear both}", (screen) => {
    shown.set(false);
    frame(screen);
    frame(screen, 50);
    const [red] = colorAt(screen, 5, 5);
    expect(red! > 90 && red! < 170).toBe(true);
    frame(screen, 200);
    frame(screen);
    expect(colorAt(screen, 5, 5)).toEqual([255, 255, 255]);
  });
});

test("a modal written inside what scrolled is in the middle of the window, and what is in it scrolls", () => {
  const shown = signal(false), n = signal(0);
  const Dialog = (): UINode => shown.get() ? jsx("dialog", { open: true, modal: true, children: [jsx("div", { style: { height: "50px", background: "#ff0" } }), jsx("div", { style: { height: "300px" }, children: String(n.get()) })] }) : "";
  open(() => jsx("div", { id: "page", children: jsx("div", { id: "list", children: [jsx("div", { style: { height: "900px" } }), jsx("div", { style: { position: "sticky", top: "0px", padding: "7px" }, children: jsx(Dialog, {}) }), jsx("div", { style: { height: "900px" } })] }) }), CSS, (screen) => {
    screen.wheel(10, 10, 0, 700);
    frame(screen);
    shown.set(true);
    frame(screen);
    expect([colorAt(screen, 101, 151), colorAt(screen, 198, 198), colorAt(screen, 101, 248), colorAt(screen, 99, 200)[0]]).toEqual([[255, 255, 0], [255, 255, 0], [255, 0, 0], 229]);
    screen.wheel(150, 200, 0, 60);
    frame(screen);
    expect(colorAt(screen, 101, 151)).toEqual([255, 0, 0]);
    n.set(1);
    frame(screen);
    expect(colorAt(screen, 101, 151)).toEqual([255, 0, 0]);
  });
});

test("the modal that runs again is the same one", () => {
  const n = signal(0);
  const Dialog = (): UINode => jsx("dialog", { open: true, modal: true, children: [String(n.get()), jsx("input", { id: "a" })] });
  open(() => jsx("div", { id: "page", children: [jsx("input", { id: "behind", autoFocus: true }), jsx(Dialog, {})] }), CSS, (screen) => {
    screen.key(KEY_TAB, 0);
    expect(screen.focus?.element?.id).toBe("a");
    n.set(1);
    frame(screen);
    screen.resize(320, 400, 1);
    frame(screen);
    expect([screen.focus?.element?.id, screen.closeModal()]).toEqual(["a", true]);
  });
});

test("a still modal draws nothing, a touch looks only at it, and opening it a thousand times leaves nothing behind", () => {
  const shown = signal(false), rows = Array.from({ length: 500 }, (_, i) => jsx("div", { className: "row", key: String(i), children: "r" }));
  const Dialog = (): UINode => shown.get() ? jsx("dialog", { open: true, modal: true, children: jsx("button", { children: "ok" }) }) : "";
  open(() => jsx("div", { id: "page", children: [jsx("div", { id: "list", children: rows }), jsx(Dialog, {})] }), CSS, (screen) => {
    const turn = (): void => { shown.set(true); frame(screen); screen.key(KEY_TAB, 0); shown.set(false); frame(screen); };
    turn();
    const nodes = nodeEnd(), places = screen.tree.places.length, most = (): number => Math.max(...screen.tree.places.map((place) => place.id)), ids = most();
    for (let i = 0; i < 1000; i++) turn();
    expect([nodeEnd(), screen.tree.places.length, most(), screen.tree.tops.length]).toEqual([nodes, places, ids, 0]);
    shown.set(true);
    frame(screen);
    expect([frame(screen), frame(screen, 5000)]).toEqual([false, false]);
    const before = nodesWalked;
    screen.at(150, 200);
    expect(nodesWalked - before).toBeLessThan(8);
  });
});
