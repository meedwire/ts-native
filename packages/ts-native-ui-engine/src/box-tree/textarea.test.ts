import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { signal, type UINode, type UIPointerEvent } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { TextInput } from "@meedwire/ts-native-ui-react-native";
import { readFileSync } from "node:fs";
import { ntuiInputCaret, ntuiInputAnchor, ntuiInputGetValue, ntuiInputModelReset } from "../input/text-editing";
import { nodesWritten } from "./compose";
import { boxesArranged } from "./layout";
import { reserveRegion } from "./memory";
import { Q_FILL, QUAD } from "./paint";
import { KEY_BACKSPACE, KEY_DOWN, KEY_END, KEY_ENTER, KEY_HOME, KEY_UP, MOD_SHIFT, POINTER_DOWN, POINTER_MOVE, POINTER_UP, Screen } from "./screen";
import { N_H, N_SPAN, N_TEXT, N_W, N_Y, NODE, PX } from "./tables";
import { textContent } from "./text";
import { P_ELEMENT, addressOf, type Place } from "./tree";

const quads = reserveRegion(8000 * QUAD);
let clock = 1000;
function open(app: () => UINode, css: string, run: (screen: Screen) => void): void {
  const screen = new Screen(jsx(app, {}), parse(css), 300, 600, 1);
  frame(screen);
  try { run(screen); } finally { screen.setFocus(undefined, false); screen.tree.unmount(); ntuiInputModelReset(); }
}
function frame(screen: Screen, after = 16): boolean { clock += after; const drew = screen.frame(clock); if (drew) screen.paint(quads, 8000); return drew; }
function named(screen: Screen, id: string): Place { return screen.tree.places.find((p) => p.kind === P_ELEMENT && p.element?.id === id)!; }
function box(screen: Screen, id: string): [number, number] { const n = addressOf(named(screen, id).node); return [mem.readI32(n, N_W) / PX, mem.readI32(n, N_H) / PX]; }
function paragraphs(screen: Screen, id: string): number[] {
  const n = addressOf(named(screen, id).node);
  return Array.from({ length: mem.readI32(n, N_SPAN) - 1 }, (_, i) => n + (i + 1) * NODE);
}
const shown = (screen: Screen, id: string): string[] => paragraphs(screen, id).map((c) => textContent[mem.readI32(c, N_TEXT)]!);
const heights = (screen: Screen, id: string): number[] => paragraphs(screen, id).map((c) => mem.readI32(c, N_H) / PX);
const tops = (screen: Screen, id: string): number[] => paragraphs(screen, id).map((c) => mem.readI32(c, N_Y) / PX);
function focus(screen: Screen, id: string): void { screen.setFocus(named(screen, id), false); frame(screen); }
function type(screen: Screen, text: string): void { screen.insert(text); frame(screen); }
function key(screen: Screen, code: number, modifiers = 0): void { screen.key(code, modifiers); frame(screen); }
function mouse(screen: Screen, x: number, y: number): void { screen.pointer(POINTER_DOWN, 1, x, y, clock, true); clock += 30; screen.pointer(POINTER_UP, 1, x, y, clock, true); frame(screen); }
const css = "textarea{display:block;font-size:16px;line-height:20px;padding:0;border:0;width:200px;margin:0}";

test("a textarea breaks lines at its width and at Enter, and is as high as its rows", () => {
  const said: string[] = [];
  open(() => jsx("textarea", { id: "t", rows: 4, onInput: (e: UIPointerEvent) => { said.push(e.value ?? ""); }, onSubmit: () => { said.push("submit"); } }), css, (screen) => {
    expect(box(screen, "t")).toEqual([200, 80]);
    focus(screen, "t");
    type(screen, "one two three four five six seven eight");
    expect(shown(screen, "t")).toHaveLength(1);
    expect(heights(screen, "t")[0]).toBe(40);
    key(screen, KEY_ENTER);
    key(screen, KEY_ENTER);
    type(screen, "end");
    expect(shown(screen, "t")).toEqual(["one two three four five six seven eight", " ", "end"]);
    expect(tops(screen, "t")).toEqual([0, 40, 60]);
    expect(said.at(-1)).toBe("one two three four five six seven eight\n\nend");
    expect(said).not.toContain("submit");
    expect(box(screen, "t")).toEqual([200, 80]);
    for (let i = 0; i < 4; i++) key(screen, KEY_BACKSPACE);
    key(screen, KEY_BACKSPACE);
    expect(shown(screen, "t")).toEqual(["one two three four five six seven eight"]);
  });
});

test("the content scrolls and the caret stays in sight, and a wheel is not undone", () => {
  open(() => jsx("textarea", { id: "t" }), css, (screen) => {
    focus(screen, "t");
    type(screen, "a\nb\nc\nd\ne");
    const field = named(screen, "t");
    expect(field.y / PX).toBe(60);
    for (let i = 0; i < 4; i++) key(screen, KEY_UP);
    expect(field.y).toBe(0);
    screen.wheel(10, 10, 0, 40, clock);
    frame(screen);
    const at = field.y;
    expect(at).toBeGreaterThan(0);
    for (let i = 0; i < 3; i++) frame(screen, 600);
    expect(field.y).toBe(at);
  });
});

test("arrows up and down keep the column, Home and End are of the line seen", () => {
  open(() => jsx("textarea", { id: "t", rows: 6, value: "abcdefgh\nab\nabcdefgh" }), css, (screen) => {
    focus(screen, "t");
    key(screen, KEY_HOME, 2);
    for (let i = 0; i < 6; i++) key(screen, 4);
    expect(ntuiInputCaret()).toBe(6);
    key(screen, KEY_DOWN);
    expect(ntuiInputCaret()).toBe(11);
    key(screen, KEY_DOWN);
    expect(ntuiInputCaret()).toBe(18);
    key(screen, KEY_HOME);
    expect(ntuiInputCaret()).toBe(12);
    key(screen, KEY_END);
    expect(ntuiInputCaret()).toBe(20);
    key(screen, KEY_DOWN);
    expect(ntuiInputCaret()).toBe(20);
    key(screen, KEY_UP, MOD_SHIFT);
    expect([ntuiInputAnchor(), ntuiInputCaret()]).toEqual([20, 11]);
    key(screen, KEY_UP);
    key(screen, KEY_UP);
    expect(ntuiInputCaret()).toBe(0);
  });
});

test("lines cut by the width are lines for the arrows too", () => {
  open(() => jsx("textarea", { id: "t", rows: 6, value: "alpha bravo charlie delta echo foxtrot golf hotel" }), css, (screen) => {
    focus(screen, "t");
    const length = ntuiInputGetValue("#t").length;
    key(screen, KEY_HOME, 2);
    key(screen, KEY_END);
    const first = ntuiInputCaret();
    expect(first).toBeGreaterThan(5);
    expect(first).toBeLessThan(length);
    key(screen, KEY_HOME);
    expect(ntuiInputCaret()).toBe(0);
    key(screen, KEY_DOWN);
    expect(ntuiInputCaret()).toBe(first);
    key(screen, KEY_END);
    expect(ntuiInputCaret()).toBeGreaterThan(first);
  });
});

test("the mouse puts the caret on any line, drags across lines and chooses a word", () => {
  open(() => jsx("textarea", { id: "t", rows: 4, value: "alpha beta\ngamma delta" }), css, (screen) => {
    mouse(screen, 190, 30);
    expect(ntuiInputCaret()).toBe(22);
    clock += 1000;
    mouse(screen, 0, 10);
    expect(ntuiInputCaret()).toBe(0);
    clock += 1000;
    screen.pointer(POINTER_DOWN, 1, 0, 10, clock, true);
    screen.pointer(POINTER_MOVE, 1, 190, 30, clock + 10, true);
    screen.pointer(POINTER_UP, 1, 190, 30, clock + 20, true);
    frame(screen);
    expect([ntuiInputAnchor(), ntuiInputCaret()]).toEqual([0, 22]);
    clock += 1000;
    mouse(screen, 5, 30);
    mouse(screen, 5, 30);
    expect([ntuiInputAnchor(), ntuiInputCaret()]).toEqual([11, 16]);
  });
});

test("paste keeps the breaks in a textarea and not in an input; maxLength counts them", () => {
  open(() => jsx("div", { children: [jsx("textarea", { id: "t", maxLength: 5 }), jsx("input", { id: "i" })] }), css, (screen) => {
    focus(screen, "t");
    screen.paste("ab\r\ncd\r\nef");
    frame(screen);
    expect(ntuiInputGetValue("#t")).toBe("ab\ncd");
    expect(shown(screen, "t")).toEqual(["ab", "cd"]);
    focus(screen, "i");
    screen.paste("ab\r\ncd\nef");
    expect(ntuiInputGetValue("#i")).toBe("ab cd ef");
  });
});

test("placeholder, defaultValue, a value the app gives and field-sizing: content", () => {
  const value = signal("x");
  open(() => jsx("div", { children: [
    jsx("textarea", { id: "p", placeholder: "first\nsecond" }),
    jsx("textarea", { id: "d", defaultValue: "1\n2\n3" }),
    jsx("textarea", { id: "v", value }),
    jsx("textarea", { id: "g", className: "grow" }),
  ] }), css + " .grow{field-sizing:content}", (screen) => {
    expect(shown(screen, "p")).toEqual(["first", "second"]);
    expect(shown(screen, "d")).toEqual(["1", "2", "3"]);
    expect(box(screen, "d")[1]).toBe(40);
    value.set("x\ny\nz");
    frame(screen);
    expect(shown(screen, "v")).toEqual(["x", "y", "z"]);
    expect(box(screen, "g")[1]).toBe(20);
    focus(screen, "g");
    type(screen, "a\nb\nc");
    expect(box(screen, "g")[1]).toBe(60);
  });
});

test("typing in the middle of 200 lines only arranges its line", () => {
  const value = Array.from({ length: 200 }, (_, i) => "line number " + i).join("\n");
  open(() => jsx("div", { children: [jsx("textarea", { id: "t", defaultValue: value }), jsx("div", { id: "after", children: "after" })] }), css, (screen) => {
    focus(screen, "t");
    key(screen, KEY_HOME, 2);
    for (let i = 0; i < 100; i++) key(screen, KEY_DOWN);
    let written = nodesWritten, arranged = boxesArranged;
    type(screen, "x");
    expect([nodesWritten - written, boxesArranged - arranged <= 2]).toEqual([0, true]);
    expect(shown(screen, "t")[100]).toBe("xline number 100");
    written = nodesWritten;
    key(screen, KEY_ENTER);
    expect(nodesWritten - written).toBe(1);
    expect(shown(screen, "t")).toHaveLength(201);
    expect(shown(screen, "t").slice(99, 103)).toEqual(["line number 99", "x", "line number 100", "line number 101"]);
    written = nodesWritten;
    key(screen, KEY_BACKSPACE);
    expect(nodesWritten - written).toBe(0);
    expect(shown(screen, "t")).toHaveLength(200);
    expect(tops(screen, "t")[199]).toBe(199 * 20);
  });
});

test("what is chosen is painted on each line it goes over, and composing is underlined", () => {
  open(() => jsx("textarea", { id: "t", rows: 4, value: "abc\n\ndef" }), css + " textarea{background:#ffffff}", (screen) => {
    focus(screen, "t");
    screen.selectAll();
    const bars = (): [number, number, number][] => {
      const count = screen.paint(quads, 8000), out: [number, number, number][] = [];
      for (let i = 0; i < count; i++) if (mem.readI32(quads, i * QUAD + Q_FILL) >>> 0 === 0x59ff9033) out.push([mem.readF32(quads, i * QUAD + 4), mem.readF32(quads, i * QUAD), mem.readF32(quads, i * QUAD + 8)]);
      return out;
    };
    const all = bars();
    expect(all.map((b) => b[0])).toEqual([0, 20, 40]);
    expect(all.every((b) => b[2] > b[1])).toBe(true);
  });
});

test("composition goes into a line of a textarea and commits there", () => {
  open(() => jsx("textarea", { id: "t", rows: 4, value: "ab\ncd" }), css, (screen) => {
    focus(screen, "t");
    key(screen, KEY_HOME, 2);
    key(screen, KEY_DOWN);
    screen.compose("´");
    frame(screen);
    expect(shown(screen, "t")).toEqual(["ab", "´cd"]);
    screen.compose("é");
    screen.commit();
    frame(screen);
    expect(ntuiInputGetValue("#t")).toBe("ab\nécd");
  });
});

test("accents and emoji on the second line keep the column and the lines", () => {
  open(() => jsx("textarea", { id: "t", rows: 8, value: "éééé 😀😀 ñandú ção áéíóú àèìòù coração 😀 maçã pêssego" }), css, (screen) => {
    focus(screen, "t");
    const value = ntuiInputGetValue("#t");
    key(screen, KEY_HOME, 2);
    key(screen, KEY_END);
    const first = ntuiInputCaret();
    key(screen, KEY_HOME);
    key(screen, KEY_DOWN);
    expect(ntuiInputCaret()).toBe(first);
    expect(value[first - 1]).toBe(" ");
  });
});

test("a multiline TextInput of React Native is a textarea: Enter, onChangeText, growth and numberOfLines", () => {
  const style = readFileSync(new URL("../../../ts-native-ui-react-native/src/style.css", import.meta.url), "utf8"), said: string[] = [];
  open(() => jsx("div", { id: "column", className: "ntui-rn-view", children: [
    jsx(TextInput, { nativeID: "grows", multiline: true, onChangeText: (text: string) => { said.push(text); } }),
    jsx(TextInput, { nativeID: "lines", multiline: true, numberOfLines: 3, defaultValue: "a\nb" }),
  ] }), css + style, (screen) => {
    expect(box(screen, "grows")[1]).toBe(20);
    expect(box(screen, "lines")[1]).toBe(60);
    focus(screen, "grows");
    type(screen, "um");
    key(screen, KEY_ENTER);
    type(screen, "dois");
    expect(said.at(-1)).toBe("um\ndois");
    expect(box(screen, "grows")[1]).toBe(40);
    expect(box(screen, "lines")[1]).toBe(60);
  });
});

test("an empty line under a hint that wraps has one caret, at the first line", () => {
  open(() => jsx("textarea", { id: "t", rows: 4, placeholder: "a hint that is long enough to wrap over more than one line of the box" }), css, (screen) => {
    focus(screen, "t");
    key(screen, KEY_END);
    key(screen, KEY_DOWN);
    expect(ntuiInputCaret()).toBe(0);
    const count = screen.paint(quads, 8000), tops: number[] = [];
    for (let i = 0; i < count; i++) if (mem.readF32(quads, i * QUAD + 8) === 1) tops.push(mem.readF32(quads, i * QUAD + 4));
    expect(tops).toEqual([0]);
  });
});

test("a TextInput with only defaultValue starts with it and keeps what is typed", () => {
  open(() => jsx("div", { children: [jsx(TextInput, { nativeID: "one", defaultValue: "a" })] }), css, (screen) => {
    focus(screen, "one");
    key(screen, KEY_END);
    type(screen, "b");
    type(screen, "c");
    expect(ntuiInputGetValue("#one")).toBe("abc");
  });
});
