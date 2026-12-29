import { expect, test } from "bun:test";
import { parse } from "@meedwire/ts-native-ui-css";
import { focusOn, onKey, signal, type UIKeyPress, type UINode } from "@meedwire/ts-native-ui";
import { jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { ntuiInputGetValue, ntuiInputModelReset } from "../input/text-editing";
import { reserveRegion } from "./memory";
import { QUAD } from "./paint";
import { KEY_ENTER, KEY_ESCAPE, KEY_TAB, MOD_CTRL, MOD_META, Screen } from "./screen";
import { P_ELEMENT } from "./tree";

const quads = reserveRegion(4000 * QUAD), RIGHT = 4;
let clock = 1000;
function frame(screen: Screen): void { clock += 16; if (screen.frame(clock)) screen.paint(quads, 4000); }
function open(app: () => UINode, run: (screen: Screen) => void): void {
  const screen = new Screen(jsx(app, {}), parse("body{margin:0}"), 300, 600, 1);
  frame(screen);
  try { run(screen); } finally { screen.setFocus(undefined, false); screen.tree.unmount(); ntuiInputModelReset(); }
}
const focus = (screen: Screen, id: string): void => { screen.setFocus(screen.tree.places.find((p) => p.kind === P_ELEMENT && p.element?.id === id), false); frame(screen); };
const said = ({ key, shift, ctrl, alt, meta, typing }: UIKeyPress): string => [key, shift ? "shift" : "", ctrl ? "ctrl" : "", alt ? "alt" : "", meta ? "meta" : "", typing ? "typing" : ""].filter((one) => one !== "").join("+");

test("with nothing in focus, the app hears arrows, Escape and what is typed", () => {
  const heard: string[] = [];
  open(() => { onKey((press) => { heard.push(said(press)); return true; }); return jsx("div", {}); }, (screen) => {
    expect(screen.key(RIGHT, 0)).toBe(true);
    expect(screen.key(KEY_ESCAPE, 1)).toBe(true);
    screen.insert("/");
    screen.insert("á");
    expect(heard).toEqual(["ArrowRight", "Escape+shift", "/", "á"]);
  });
});

test("in a field a key comes first to the app, and a letter is of the field", () => {
  const heard: string[] = [];
  let takes = false;
  open(() => { onKey((press) => { heard.push(said(press)); return takes; }); return jsx("input", { id: "f" }); }, (screen) => {
    focus(screen, "f");
    screen.insert("a");
    expect(ntuiInputGetValue("#f")).toBe("a");
    takes = true;
    expect(screen.key(KEY_ESCAPE, 0)).toBe(true);
    expect(screen.focus?.element?.id).toBe("f");
    takes = false;
    screen.key(KEY_ESCAPE, 0);
    expect(screen.focus).toBeUndefined();
    expect(heard).toEqual(["Escape+typing", "Escape+typing"]);
  });
});

test("a key that is part of an accent being written is not of the app", () => {
  let heard = 0;
  open(() => { onKey(() => { heard++; return true; }); return jsx("input", { id: "f" }); }, (screen) => {
    focus(screen, "f");
    screen.compose("´");
    screen.key(KEY_ESCAPE, 0);
    expect(heard).toBe(0);
  });
});

test("what is pasted with no field in focus is not a key", () => {
  let heard = 0;
  open(() => { onKey(() => { heard++; return true; }); return jsx("div", {}); }, (screen) => { screen.paste("p"); expect(heard).toBe(0); });
});

test("a letter with a modifier comes as the letter, also while typing", () => {
  const heard: string[] = [];
  open(() => { onKey((press) => { heard.push(said(press)); return true; }); return jsx("input", { id: "f" }); }, (screen) => {
    focus(screen, "f");
    expect(screen.key(0x73, MOD_META)).toBe(true);
    expect(screen.key(0x53, MOD_CTRL)).toBe(true);
    expect(screen.key(KEY_ENTER, MOD_META)).toBe(true);
    expect(ntuiInputGetValue("#f")).toBe("");
    expect(heard).toEqual(["s+meta+typing", "s+ctrl+typing", "Enter+meta+typing"]);
  });
});

test("the higher layer is asked first, then the one that came last; the first that takes it ends it", () => {
  const heard: string[] = [];
  const listen = (name: string, takes: boolean, layer: number): (() => void) => onKey(() => { heard.push(name); return takes; }, layer);
  open(() => jsx("div", {}), (screen) => {
    const ends = [listen("sheet", false, 1), listen("old", true, 0), listen("new", false, 0)];
    screen.key(KEY_ESCAPE, 0);
    expect(heard).toEqual(["sheet", "new", "old"]);
    ends.forEach((end) => end());
    expect(screen.key(KEY_ESCAPE, 0)).toBe(false);
  });
});

test("a component that leaves stops hearing, and one that runs again hears once", () => {
  const shown = signal(true), turn = signal(0);
  let heard = 0;
  const Panel = (): UINode => { turn.get(); onKey(() => { heard++; return true; }); return jsx("p", { children: "panel" }); };
  open(() => jsxs("div", { children: [shown.get() ? jsx(Panel, {}) : null] }), (screen) => {
    turn.set(1);
    frame(screen);
    screen.key(KEY_ESCAPE, 0);
    expect(heard).toBe(1);
    shown.set(false);
    frame(screen);
    expect(screen.key(KEY_ESCAPE, 0)).toBe(false);
    expect(heard).toBe(1);
  });
});

test("with no one listening, Tab, Enter and Escape do what they did", () => {
  let clicks = 0;
  open(() => jsx("button", { id: "b", tabIndex: 0, onClick: () => { clicks++; }, children: "ok" }), (screen) => {
    expect(screen.key(KEY_ESCAPE, 0)).toBe(false);
    expect(screen.key(0x73, MOD_META)).toBe(false);
    screen.key(KEY_TAB, 0);
    expect(screen.focus?.element?.id).toBe("b");
    screen.key(KEY_ENTER, 0);
    expect(clicks).toBe(1);
  });
});

test("a key held with META that the app does not take changes nothing in a field", () => {
  open(() => jsx("textarea", { id: "f" }), (screen) => {
    focus(screen, "f");
    screen.insert("ab");
    for (const code of [KEY_ENTER, 1, 0x73]) expect(screen.key(code, MOD_META)).toBe(false);
    expect(ntuiInputGetValue("#f")).toBe("ab");
  });
});

test("focusOn gives the focus by the id, also to a field that is only now on the page, and tells it", () => {
  const shown = signal(false), heard: string[] = [];
  const field = (id: string): UINode => jsx("input", { id, onFocus: () => heard.push(id), onBlur: () => heard.push("left " + id) });
  open(() => jsxs("div", { children: [jsx("p", { id: "text", children: "a" }), field("a"), shown.get() ? field("b") : null] }), (screen) => {
    focusOn("#a");
    frame(screen);
    expect(screen.focus?.element?.id).toBe("a");
    for (const id of ["#none", "#text"]) { focusOn(id); frame(screen); expect(screen.focus?.element?.id).toBe("a"); }
    shown.set(true);
    focusOn("#b");
    frame(screen);
    screen.insert("x");
    expect(ntuiInputGetValue("#b")).toBe("x");
    expect(heard).toEqual(["a", "left a", "b"]);
  });
});
